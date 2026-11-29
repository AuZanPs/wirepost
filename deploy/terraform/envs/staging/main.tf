/**
 * Staging: scales to zero, zonal database, no deletion protection.
 * Deployed by every push to main.
 */

module "wirepost" {
  source = "../../modules/platform"

  project_id      = var.project_id
  region          = var.region
  environment     = "staging"
  bootstrap_image = var.bootstrap_image
  public_url      = var.public_url

  otel_collector_config = file("${path.module}/../../../otel/collector-cloudrun.yaml")

  egress_ip_count = 1

  db_tier              = "db-g1-small"
  db_availability_type = "ZONAL"
  db_retained_backups  = 3
  db_password_version  = var.db_password_version
  deletion_protection  = false

  api = {
    min_instances = 0
    max_instances = 4
  }

  dispatcher = {
    min_instances = 0
    max_instances = 4
  }

  log_level            = "debug"
  retention_days       = 7
  token_secret_version = var.token_secret_version

  billing_provider = var.billing_provider
  dodo_environment = var.dodo_environment
  dodo_products    = var.dodo_products

  alert_email            = var.alert_email
  signup_alert_threshold = 10

  # Only workflows running on refs/heads/main may deploy; pull requests get the
  # read-only planner for `terraform plan`.
  deployer_principal_filter = "attribute.ref/refs/heads/main"
  create_planner            = true
  state_bucket              = var.state_bucket
}
