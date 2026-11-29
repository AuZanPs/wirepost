/**
 * Cloud Scheduler job that calls the dispatcher's sweep endpoint with an OIDC
 * token. The sweep re-enqueues deliveries whose retry time has come and runs
 * retention cleanup.
 */

resource "google_cloud_scheduler_job" "this" {
  project          = var.project_id
  region           = var.region
  name             = var.name
  description      = var.description
  schedule         = var.schedule
  time_zone        = "Etc/UTC"
  attempt_deadline = var.attempt_deadline
  paused           = var.paused

  # A missed sweep is covered by the next one a minute later.
  retry_config {
    retry_count = 0
  }

  http_target {
    http_method = "POST"
    uri         = var.target_url

    headers = {
      "Content-Type" = "application/json"
    }
    body = base64encode("{}")

    oidc_token {
      service_account_email = var.service_account_email
      audience              = var.audience
    }
  }
}
