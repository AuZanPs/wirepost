/**
 * Generic Cloud Run (v2) service for one Wirepost role.
 *
 * - Direct VPC egress with ALL_TRAFFIC, so every outbound request (webhooks
 *   included) leaves through Cloud NAT and its static IPs.
 * - Optional Cloud SQL socket mount at /cloudsql.
 * - Optional OpenTelemetry Collector sidecar. Its config lives in Secret
 *   Manager and is mounted as a file, so it can change without a new image.
 *
 * CI owns the application image after the first apply (`gcloud run deploy
 * --container app --image ...`), so Terraform ignores image changes.
 */

locals {
  app_container_name       = "app"
  collector_container_name = "otel-collector"
  collector_enabled        = var.otel_collector != null
  collector_config_dir     = "/etc/otelcol-contrib"
  cloudsql_enabled         = length(var.cloudsql_instances) > 0

  invokers = toset(concat(
    var.allow_unauthenticated ? ["allUsers"] : [],
    var.invoker_members,
  ))
}

resource "google_cloud_run_v2_service" "this" {
  project             = var.project_id
  name                = var.name
  location            = var.region
  description         = var.description
  ingress             = var.ingress
  custom_audiences    = length(var.custom_audiences) > 0 ? var.custom_audiences : null
  deletion_protection = var.deletion_protection
  labels              = var.labels

  template {
    service_account                  = var.service_account_email
    execution_environment            = "EXECUTION_ENVIRONMENT_GEN2"
    max_instance_request_concurrency = var.concurrency
    timeout                          = var.request_timeout
    labels                           = var.labels

    scaling {
      min_instance_count = var.min_instances
      max_instance_count = var.max_instances
    }

    vpc_access {
      egress = var.vpc_egress

      network_interfaces {
        network    = var.network
        subnetwork = var.subnetwork
        tags       = var.network_tags
      }
    }

    containers {
      name       = local.app_container_name
      image      = var.image
      args       = var.args
      depends_on = local.collector_enabled ? [local.collector_container_name] : null

      ports {
        name           = "http1"
        container_port = var.container_port
      }

      resources {
        limits = {
          cpu    = var.cpu
          memory = var.memory
        }
        cpu_idle          = var.cpu_idle
        startup_cpu_boost = var.startup_cpu_boost
      }

      dynamic "env" {
        for_each = var.env
        content {
          name  = env.key
          value = env.value
        }
      }

      dynamic "env" {
        for_each = var.secret_env
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = env.value.secret
              version = env.value.version
            }
          }
        }
      }

      dynamic "volume_mounts" {
        for_each = local.cloudsql_enabled ? [1] : []
        content {
          name       = "cloudsql"
          mount_path = "/cloudsql"
        }
      }

      startup_probe {
        initial_delay_seconds = 0
        period_seconds        = 2
        timeout_seconds       = 1
        failure_threshold     = 30

        http_get {
          path = var.health_path
          port = var.container_port
        }
      }

      liveness_probe {
        initial_delay_seconds = 10
        period_seconds        = 30
        timeout_seconds       = 3
        failure_threshold     = 3

        http_get {
          path = var.health_path
          port = var.container_port
        }
      }
    }

    dynamic "containers" {
      for_each = local.collector_enabled ? [var.otel_collector] : []
      content {
        name  = local.collector_container_name
        image = containers.value.image
        args  = ["--config=${local.collector_config_dir}/config.yaml"]

        resources {
          limits = {
            cpu    = containers.value.cpu
            memory = containers.value.memory
          }
          cpu_idle = var.cpu_idle
        }

        dynamic "env" {
          for_each = containers.value.env
          content {
            name  = env.key
            value = env.value
          }
        }

        volume_mounts {
          name       = "otel-config"
          mount_path = local.collector_config_dir
        }

        # The app container waits for this probe before it starts, so spans
        # emitted during boot are not lost.
        startup_probe {
          initial_delay_seconds = 0
          period_seconds        = 2
          timeout_seconds       = 1
          failure_threshold     = 15

          http_get {
            path = "/"
            port = 13133
          }
        }
      }
    }

    dynamic "volumes" {
      for_each = local.cloudsql_enabled ? [1] : []
      content {
        name = "cloudsql"
        cloud_sql_instance {
          instances = var.cloudsql_instances
        }
      }
    }

    dynamic "volumes" {
      for_each = local.collector_enabled ? [var.otel_collector] : []
      content {
        name = "otel-config"
        secret {
          secret       = volumes.value.config_secret
          default_mode = 292 # 0444

          items {
            version = volumes.value.config_secret_version
            path    = "config.yaml"
          }
        }
      }
    }
  }

  traffic {
    type    = "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST"
    percent = 100
  }

  lifecycle {
    ignore_changes = [
      template[0].containers[0].image,
      template[0].revision,
      client,
      client_version,
    ]
  }
}

resource "google_cloud_run_v2_service_iam_member" "invokers" {
  for_each = local.invokers

  project  = var.project_id
  location = google_cloud_run_v2_service.this.location
  name     = google_cloud_run_v2_service.this.name
  role     = "roles/run.invoker"
  member   = each.value
}
