/**
 * Cloud SQL for PostgreSQL 16, private IP only.
 *
 * The application user's password is generated as an ephemeral value and sent
 * to Cloud SQL and Secret Manager through write-only arguments, so it never
 * lands in Terraform state or plan files. Bump `password_version` to rotate it:
 * the user and both secrets are updated in the same apply.
 */

locals {
  connection_name = google_sql_database_instance.this.connection_name

  secret_replication_locations = length(var.secret_replica_locations) > 0 ? var.secret_replica_locations : [var.region]
}

resource "google_sql_database_instance" "this" {
  project             = var.project_id
  name                = var.instance_name
  region              = var.region
  database_version    = "POSTGRES_16"
  deletion_protection = var.deletion_protection

  settings {
    edition                     = "ENTERPRISE"
    tier                        = var.tier
    availability_type           = var.availability_type
    disk_type                   = "PD_SSD"
    disk_size                   = var.disk_size_gb
    disk_autoresize             = true
    disk_autoresize_limit       = var.disk_autoresize_limit_gb
    deletion_protection_enabled = var.deletion_protection
    user_labels                 = var.labels

    ip_configuration {
      ipv4_enabled                                  = false
      private_network                               = var.network_id
      enable_private_path_for_google_cloud_services = true
      ssl_mode                                      = "ENCRYPTED_ONLY"
    }

    backup_configuration {
      enabled                        = true
      point_in_time_recovery_enabled = true
      start_time                     = var.backup_start_time
      location                       = var.backup_location
      transaction_log_retention_days = var.transaction_log_retention_days

      backup_retention_settings {
        retained_backups = var.retained_backups
        retention_unit   = "COUNT"
      }
    }

    maintenance_window {
      day          = var.maintenance_window.day
      hour         = var.maintenance_window.hour
      update_track = "stable"
    }

    insights_config {
      query_insights_enabled  = true
      query_plans_per_minute  = 5
      query_string_length     = 2048
      record_application_tags = true
      record_client_address   = false
    }

    database_flags {
      name  = "cloudsql.iam_authentication"
      value = "on"
    }

    database_flags {
      name  = "log_min_duration_statement"
      value = tostring(var.slow_query_threshold_ms)
    }

    database_flags {
      name  = "log_lock_waits"
      value = "on"
    }

    database_flags {
      name  = "log_temp_files"
      value = "0"
    }

    dynamic "database_flags" {
      for_each = var.max_connections == null ? [] : [var.max_connections]
      content {
        name  = "max_connections"
        value = tostring(database_flags.value)
      }
    }
  }

  lifecycle {
    # Cloud SQL may report a larger disk after autoresize; do not shrink it back.
    ignore_changes = [settings[0].disk_size]
  }
}

resource "google_sql_database" "app" {
  project  = var.project_id
  instance = google_sql_database_instance.this.name
  name     = var.database_name

  # Dropping the database with Terraform is never what we want.
  deletion_policy = "ABANDON"
}

ephemeral "random_password" "app" {
  length  = 40
  special = false
}

resource "google_sql_user" "app" {
  project             = var.project_id
  instance            = google_sql_database_instance.this.name
  name                = var.user_name
  type                = "BUILT_IN"
  password_wo         = ephemeral.random_password.app.result
  password_wo_version = var.password_version
  deletion_policy     = "ABANDON"
}

# The bare password, for operators who need to connect with psql through the
# Cloud SQL Auth Proxy.
resource "google_secret_manager_secret" "password" {
  project   = var.project_id
  secret_id = "${var.secret_prefix}-db-password"
  labels    = var.labels

  replication {
    user_managed {
      dynamic "replicas" {
        for_each = local.secret_replication_locations
        content {
          location = replicas.value
        }
      }
    }
  }
}

resource "google_secret_manager_secret_version" "password" {
  secret                 = google_secret_manager_secret.password.id
  secret_data_wo         = ephemeral.random_password.app.result
  secret_data_wo_version = var.password_version

  depends_on = [google_sql_user.app]
}

# The full DSN consumed by the services as DATABASE_URL. Cloud Run mounts the
# Cloud SQL socket at /cloudsql/<connection name>.
resource "google_secret_manager_secret" "database_url" {
  project   = var.project_id
  secret_id = "${var.secret_prefix}-database-url"
  labels    = var.labels

  replication {
    user_managed {
      dynamic "replicas" {
        for_each = local.secret_replication_locations
        content {
          location = replicas.value
        }
      }
    }
  }
}

resource "google_secret_manager_secret_version" "database_url" {
  secret                 = google_secret_manager_secret.database_url.id
  secret_data_wo         = "postgres://${var.user_name}:${ephemeral.random_password.app.result}@/${var.database_name}?host=/cloudsql/${local.connection_name}&sslmode=disable"
  secret_data_wo_version = var.password_version

  depends_on = [google_sql_user.app, google_sql_database.app]
}
