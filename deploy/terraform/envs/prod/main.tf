/**
 * Production: regional (HA) database with deletion protection, warm instances,
 * two egress IPs. Deployed from v* tags through the protected "production"
 * GitHub environment; federation rejects tokens from any other environment.
 */

module "wirepost" {
  source = "../../modules/platform"

  project_id      = var.project_id
  region          = var.region
  environment     = "prod"
  bootstrap_image = var.bootstrap_image
  public_url      = var.public_url

  otel_collector_config = file("${path.module}/../../../otel/collector-cloudrun.yaml")

  # Publish both to customers; rotating one at a time keeps allowlists working.
  egress_ip_count = 2

  db_tier              = "db-custom-2-7680"
  db_availability_type = "REGIONAL"
  db_disk_size_gb      = 20
  db_retained_backups  = 14
  db_password_version  = var.db_password_version
  deletion_protection  = true

  api = {
    min_instances = 1
    max_instances = 20
    concurrency   = 80
  }

  dispatcher = {
    min_instances = 1
    max_instances = 40
    concurrency   = 50
    # Keep CPU allocated so the collector sidecar flushes telemetry between requests.
    cpu_idle = false
  }

  log_level            = "info"
  retention_days       = 30
  token_secret_version = var.token_secret_version

  billing_provider = var.billing_provider
  dodo_environment = var.dodo_environment
  dodo_products    = var.dodo_products

  alert_email            = var.alert_email
  signup_alert_threshold = 25

  github_environment        = "production"
  deployer_principal_filter = "attribute.repository/AuZanPs/wirepost"
  create_planner            = false
  state_bucket              = var.state_bucket
}
