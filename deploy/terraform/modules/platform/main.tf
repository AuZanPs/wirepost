/**
 * The whole Wirepost stack for one environment (one Google Cloud project).
 *
 *   GitHub Actions --WIF--> deployer SA --> Artifact Registry, Cloud Run
 *
 *   client --> wirepost-api (public) --publish--> Pub/Sub wirepost-deliveries
 *                    |                                   | push (OIDC)
 *                    v                                   v
 *              Cloud SQL (private IP) <------ wirepost-dispatcher (internal)
 *                                                        | Direct VPC egress
 *                                                        v
 *                                         Cloud NAT (static IPs) --> customer endpoints
 *
 *   Cloud Scheduler --(OIDC, every minute)--> dispatcher /internal/sweep
 *
 * Environments differ only in the variables they pass here.
 */

locals {
  labels = merge({
    app         = "wirepost"
    environment = var.environment
    managed-by  = "terraform"
  }, var.labels)

  api_service_name        = "wirepost-api"
  dispatcher_service_name = "wirepost-dispatcher"
  migrate_job_name        = "wirepost-migrate"
  topic_name              = "wirepost-deliveries"

  # Cloud Run's deterministic URL, known before the service exists. Used for
  # links the API renders (portal URLs) when no custom domain is configured.
  api_default_url = "https://${local.api_service_name}-${data.google_project.this.number}.${var.region}.run.app"
  public_url      = coalesce(var.public_url, local.api_default_url)

  # A fixed audience avoids a dependency cycle between the dispatcher (which
  # must know the audience) and its own URL. Cloud Run accepts it through
  # custom_audiences and the dispatcher verifies it again in-process.
  push_audience = "wirepost-dispatcher-${var.environment}"

  secret_prefix = "wirepost"

  required_apis = toset([
    "artifactregistry.googleapis.com",
    "cloudresourcemanager.googleapis.com",
    "cloudscheduler.googleapis.com",
    "cloudtrace.googleapis.com",
    "compute.googleapis.com",
    "iam.googleapis.com",
    "iamcredentials.googleapis.com",
    "logging.googleapis.com",
    "monitoring.googleapis.com",
    "pubsub.googleapis.com",
    "run.googleapis.com",
    "secretmanager.googleapis.com",
    "servicenetworking.googleapis.com",
    "serviceusage.googleapis.com",
    "sql-component.googleapis.com",
    "sqladmin.googleapis.com",
    "sts.googleapis.com",
  ])

  billing_enabled = var.billing_provider == "dodo"

  common_env = merge({
    WIREPOST_ENV                    = "production"
    WIREPOST_QUEUE                  = "pubsub"
    GOOGLE_CLOUD_PROJECT            = var.project_id
    WIREPOST_PUBSUB_TOPIC           = local.topic_name
    WIREPOST_PUBLIC_URL             = local.public_url
    WIREPOST_ALLOW_PRIVATE_NETWORKS = "false"
    WIREPOST_REGION                 = var.region
    WIREPOST_RETENTION_DAYS         = tostring(var.retention_days)
    OTEL_EXPORTER_OTLP_ENDPOINT     = "localhost:4317"
    LOG_LEVEL                       = var.log_level
    }, var.retry_schedule == null ? {} : {
    WIREPOST_RETRY_SCHEDULE = var.retry_schedule
  })

  billing_env = local.billing_enabled ? {
    WIREPOST_BILLING_PROVIDER    = "dodo"
    DODO_PAYMENTS_ENVIRONMENT    = var.dodo_environment
    DODO_PRODUCT_STARTER_MONTHLY = var.dodo_products.starter_monthly
    DODO_PRODUCT_STARTER_YEARLY  = var.dodo_products.starter_yearly
    DODO_PRODUCT_GROWTH_MONTHLY  = var.dodo_products.growth_monthly
    DODO_PRODUCT_GROWTH_YEARLY   = var.dodo_products.growth_yearly
    } : {
    WIREPOST_BILLING_PROVIDER = "none"
  }

  billing_secret_env = local.billing_enabled ? {
    DODO_PAYMENTS_API_KEY        = { secret = google_secret_manager_secret.dodo_api_key.secret_id, version = "latest" }
    DODO_PAYMENTS_WEBHOOK_SECRET = { secret = google_secret_manager_secret.dodo_webhook_secret.secret_id, version = "latest" }
  } : {}

  database_secret_env = {
    DATABASE_URL = { secret = module.database.database_url_secret_id, version = "latest" }
  }

  collector = {
    image         = var.otel_collector_image
    config_secret = google_secret_manager_secret.otel_config.secret_id
    env = {
      DEPLOYMENT_ENVIRONMENT = var.environment
    }
  }

  runtime_service_accounts = {
    api        = google_service_account.api
    dispatcher = google_service_account.dispatcher
    migrate    = google_service_account.migrate
  }
}

data "google_project" "this" {
  project_id = var.project_id
}

resource "google_project_service" "this" {
  for_each = local.required_apis

  project            = var.project_id
  service            = each.value
  disable_on_destroy = false
}

# ---------------------------------------------------------------------------
# Identities. One service account per role, each with only what it needs.
# ---------------------------------------------------------------------------

resource "google_service_account" "api" {
  project      = var.project_id
  account_id   = "wirepost-api"
  display_name = "Wirepost API runtime"

  depends_on = [google_project_service.this]
}

resource "google_service_account" "dispatcher" {
  project      = var.project_id
  account_id   = "wirepost-dispatcher"
  display_name = "Wirepost dispatcher runtime"

  depends_on = [google_project_service.this]
}

resource "google_service_account" "migrate" {
  project      = var.project_id
  account_id   = "wirepost-migrate"
  display_name = "Wirepost migration job runtime"

  depends_on = [google_project_service.this]
}

resource "google_service_account" "push_invoker" {
  project      = var.project_id
  account_id   = "wirepost-push-invoker"
  display_name = "Pub/Sub push to wirepost-dispatcher"

  depends_on = [google_project_service.this]
}

resource "google_service_account" "scheduler_invoker" {
  project      = var.project_id
  account_id   = "wirepost-scheduler"
  display_name = "Cloud Scheduler sweep of wirepost-dispatcher"

  depends_on = [google_project_service.this]
}

# Cloud SQL connections, limited to this instance with an IAM condition.
resource "google_project_iam_member" "sql_client" {
  for_each = local.runtime_service_accounts

  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = each.value.member

  condition {
    title       = "wirepost-instance-only"
    description = "Connect to ${module.database.instance_name} only"
    expression  = "resource.type == \"sqladmin.googleapis.com/Instance\" && resource.name == \"projects/${var.project_id}/instances/${module.database.instance_name}\""
  }
}

resource "google_project_iam_member" "telemetry" {
  for_each = {
    for pair in setproduct(["api", "dispatcher"], ["roles/cloudtrace.agent", "roles/monitoring.metricWriter"]) :
    "${pair[0]}-${pair[1]}" => { sa = pair[0], role = pair[1] }
  }

  project = var.project_id
  role    = each.value.role
  member  = local.runtime_service_accounts[each.value.sa].member
}

# The CI deployer may deploy revisions that run as the runtime identities.
resource "google_service_account_iam_member" "deployer_act_as" {
  for_each = local.runtime_service_accounts

  service_account_id = each.value.name
  role               = "roles/iam.serviceAccountUser"
  member             = module.cicd.deployer_member
}

# ---------------------------------------------------------------------------
# Secrets
# ---------------------------------------------------------------------------

ephemeral "random_password" "token_secret" {
  length  = 64
  special = false
}

resource "google_secret_manager_secret" "token_secret" {
  project   = var.project_id
  secret_id = "${local.secret_prefix}-token-secret"
  labels    = local.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.this]
}

# Write-only: the value never enters Terraform state. Bump
# token_secret_version to rotate (this invalidates outstanding portal tokens).
resource "google_secret_manager_secret_version" "token_secret" {
  secret                 = google_secret_manager_secret.token_secret.id
  secret_data_wo         = ephemeral.random_password.token_secret.result
  secret_data_wo_version = var.token_secret_version
}

resource "google_secret_manager_secret" "otel_config" {
  project   = var.project_id
  secret_id = "${local.secret_prefix}-otel-collector-config"
  labels    = local.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.this]
}

# Not sensitive; kept in Secret Manager because Cloud Run mounts secrets as files.
resource "google_secret_manager_secret_version" "otel_config" {
  secret      = google_secret_manager_secret.otel_config.id
  secret_data = var.otel_collector_config
}

# Dodo Payments credentials. Terraform creates the containers only; values are
# added out of band so they never touch state:
#   printf '%s' "$KEY" | gcloud secrets versions add wirepost-dodo-api-key --data-file=-
resource "google_secret_manager_secret" "dodo_api_key" {
  project   = var.project_id
  secret_id = "${local.secret_prefix}-dodo-api-key"
  labels    = local.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.this]
}

resource "google_secret_manager_secret" "dodo_webhook_secret" {
  project   = var.project_id
  secret_id = "${local.secret_prefix}-dodo-webhook-secret"
  labels    = local.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.this]
}

locals {
  secret_access = {
    "api-database-url"        = { secret = module.database.database_url_secret_id, sa = "api" }
    "api-token-secret"        = { secret = google_secret_manager_secret.token_secret.secret_id, sa = "api" }
    "api-otel-config"         = { secret = google_secret_manager_secret.otel_config.secret_id, sa = "api" }
    "api-dodo-api-key"        = { secret = google_secret_manager_secret.dodo_api_key.secret_id, sa = "api" }
    "api-dodo-webhook-secret" = { secret = google_secret_manager_secret.dodo_webhook_secret.secret_id, sa = "api" }
    "dispatcher-database-url" = { secret = module.database.database_url_secret_id, sa = "dispatcher" }
    "dispatcher-otel-config"  = { secret = google_secret_manager_secret.otel_config.secret_id, sa = "dispatcher" }
    "migrate-database-url"    = { secret = module.database.database_url_secret_id, sa = "migrate" }
  }
}

resource "google_secret_manager_secret_iam_member" "access" {
  for_each = local.secret_access

  project   = var.project_id
  secret_id = each.value.secret
  role      = "roles/secretmanager.secretAccessor"
  member    = local.runtime_service_accounts[each.value.sa].member
}

# ---------------------------------------------------------------------------
# Building blocks
# ---------------------------------------------------------------------------

module "network" {
  source = "../network"

  project_id      = var.project_id
  region          = var.region
  name            = "wirepost"
  subnet_cidr     = var.subnet_cidr
  egress_ip_count = var.egress_ip_count

  depends_on = [google_project_service.this]
}

module "database" {
  source = "../database"

  project_id          = var.project_id
  region              = var.region
  instance_name       = "wirepost-${var.environment}"
  network_id          = module.network.network_id
  tier                = var.db_tier
  availability_type   = var.db_availability_type
  disk_size_gb        = var.db_disk_size_gb
  deletion_protection = var.deletion_protection
  retained_backups    = var.db_retained_backups
  max_connections     = var.db_max_connections
  password_version    = var.db_password_version
  secret_prefix       = local.secret_prefix
  labels              = local.labels

  depends_on = [module.network]
}

module "cicd" {
  source = "../cicd"

  project_id                = var.project_id
  region                    = var.region
  github_repository         = var.github_repository
  github_environment        = var.github_environment
  deployer_principal_filter = var.deployer_principal_filter
  create_planner            = var.create_planner
  state_bucket              = var.state_bucket
  labels                    = local.labels

  depends_on = [google_project_service.this]
}

module "api" {
  source = "../run_service"

  project_id            = var.project_id
  region                = var.region
  name                  = local.api_service_name
  description           = "Wirepost public API and dashboard"
  image                 = var.bootstrap_image
  args                  = ["serve-api"]
  service_account_email = google_service_account.api.email
  ingress               = "INGRESS_TRAFFIC_ALL"
  allow_unauthenticated = true
  network               = module.network.network_id
  subnetwork            = module.network.subnet_id
  cloudsql_instances    = [module.database.connection_name]

  min_instances       = var.api.min_instances
  max_instances       = var.api.max_instances
  cpu                 = var.api.cpu
  memory              = var.api.memory
  concurrency         = var.api.concurrency
  cpu_idle            = var.api.cpu_idle
  request_timeout     = "30s"
  otel_collector      = local.collector
  deletion_protection = var.deletion_protection
  labels              = local.labels

  env = merge(local.common_env, local.billing_env, {
    OTEL_SERVICE_NAME = local.api_service_name
  })

  secret_env = merge(local.database_secret_env, local.billing_secret_env, {
    WIREPOST_TOKEN_SECRET = { secret = google_secret_manager_secret.token_secret.secret_id, version = "latest" }
  })

  depends_on = [
    google_secret_manager_secret_iam_member.access,
    google_secret_manager_secret_version.token_secret,
    google_secret_manager_secret_version.otel_config,
    google_project_iam_member.sql_client,
    module.database,
  ]
}

module "dispatcher" {
  source = "../run_service"

  project_id            = var.project_id
  region                = var.region
  name                  = local.dispatcher_service_name
  description           = "Wirepost delivery dispatcher (Pub/Sub push target)"
  image                 = var.bootstrap_image
  args                  = ["serve-dispatcher"]
  service_account_email = google_service_account.dispatcher.email
  ingress               = "INGRESS_TRAFFIC_INTERNAL_ONLY"
  allow_unauthenticated = false
  custom_audiences      = [local.push_audience]
  network               = module.network.network_id
  subnetwork            = module.network.subnet_id
  vpc_egress            = "ALL_TRAFFIC"
  cloudsql_instances    = [module.database.connection_name]

  invoker_members = [
    google_service_account.push_invoker.member,
    google_service_account.scheduler_invoker.member,
  ]

  min_instances       = var.dispatcher.min_instances
  max_instances       = var.dispatcher.max_instances
  cpu                 = var.dispatcher.cpu
  memory              = var.dispatcher.memory
  concurrency         = var.dispatcher.concurrency
  cpu_idle            = var.dispatcher.cpu_idle
  request_timeout     = "90s"
  otel_collector      = local.collector
  deletion_protection = var.deletion_protection
  labels              = local.labels

  env = merge(local.common_env, {
    OTEL_SERVICE_NAME      = local.dispatcher_service_name
    WIREPOST_PUSH_AUDIENCE = local.push_audience
    # Comma-separated: the Pub/Sub push identity and the Scheduler identity.
    WIREPOST_PUSH_SERVICE_ACCOUNT = join(",", [
      google_service_account.push_invoker.email,
      google_service_account.scheduler_invoker.email,
    ])
  })

  secret_env = local.database_secret_env

  depends_on = [
    google_secret_manager_secret_iam_member.access,
    google_secret_manager_secret_version.otel_config,
    google_project_iam_member.sql_client,
    module.database,
  ]
}

module "migrate" {
  source = "../run_job"

  project_id            = var.project_id
  region                = var.region
  name                  = local.migrate_job_name
  image                 = var.bootstrap_image
  args                  = ["migrate"]
  service_account_email = google_service_account.migrate.email
  network               = module.network.network_id
  subnetwork            = module.network.subnet_id
  vpc_egress            = "PRIVATE_RANGES_ONLY"
  cloudsql_instances    = [module.database.connection_name]
  deletion_protection   = var.deletion_protection
  labels                = local.labels

  env = {
    WIREPOST_ENV = "production"
    LOG_LEVEL    = var.log_level
  }
  secret_env = local.database_secret_env

  depends_on = [
    google_secret_manager_secret_iam_member.access,
    google_project_iam_member.sql_client,
    module.database,
  ]
}

module "pubsub" {
  source = "../pubsub"

  project_id                  = var.project_id
  topic_name                  = local.topic_name
  allowed_persistence_regions = [var.region]
  push_endpoint               = "${module.dispatcher.uri}/internal/pubsub/push"
  push_service_account_email  = google_service_account.push_invoker.email
  push_audience               = local.push_audience
  max_delivery_attempts       = 10
  labels                      = local.labels

  # The API publishes new deliveries; the dispatcher's sweep re-enqueues retries.
  publisher_members = [
    google_service_account.api.member,
    google_service_account.dispatcher.member,
  ]

  depends_on = [google_project_service.this]
}

module "scheduler" {
  source = "../scheduler"

  project_id            = var.project_id
  region                = var.region
  name                  = "wirepost-sweep"
  target_url            = "${module.dispatcher.uri}/internal/sweep"
  service_account_email = google_service_account.scheduler_invoker.email
  audience              = local.push_audience
  paused                = var.pause_sweeper

  depends_on = [google_project_service.this]
}

module "observability" {
  source = "../observability"

  project_id              = var.project_id
  region                  = var.region
  environment             = var.environment
  api_service_name        = module.api.name
  api_host                = trimprefix(module.api.uri, "https://")
  dispatcher_service_name = module.dispatcher.name
  push_subscription_name  = module.pubsub.push_subscription_name
  dlq_subscription_name   = module.pubsub.dead_letter_subscription_name
  sql_instance_name       = module.database.instance_name
  notification_email      = var.alert_email
  signup_threshold        = var.signup_alert_threshold
  labels                  = local.labels

  depends_on = [google_project_service.this]
}
