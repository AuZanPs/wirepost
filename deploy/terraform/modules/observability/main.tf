/**
 * Monitoring for one Wirepost environment: log-based metrics, alert policies,
 * an uptime check on the public API and a dashboard.
 */

locals {
  channels = google_monitoring_notification_channel.email[*].id

  run_services = "resource.labels.service_name=(\"${var.api_service_name}\" OR \"${var.dispatcher_service_name}\")"

  sql_database_id = "${var.project_id}:${var.sql_instance_name}"

  api_requests = "run_googleapis_com:request_count{monitored_resource=\"cloud_run_revision\",service_name=\"${var.api_service_name}\"}"
  api_5xx      = "run_googleapis_com:request_count{monitored_resource=\"cloud_run_revision\",service_name=\"${var.api_service_name}\",response_code_class=\"5xx\"}"
}

resource "google_monitoring_notification_channel" "email" {
  count = var.notification_email == null ? 0 : 1

  project      = var.project_id
  display_name = "Wirepost ${var.environment} on-call"
  type         = "email"

  labels = {
    email_address = var.notification_email
  }
}

# ---------------------------------------------------------------------------
# Log-based metrics
# ---------------------------------------------------------------------------

resource "google_logging_metric" "delivery_failures" {
  project     = var.project_id
  name        = "wirepost/delivery_failures"
  description = "Webhook attempts that did not get a 2xx from the customer endpoint."

  filter = join(" AND ", [
    "resource.type=\"cloud_run_revision\"",
    local.run_services,
    "jsonPayload.event=\"delivery.attempt\"",
    "jsonPayload.outcome!=\"success\"",
  ])

  metric_descriptor {
    metric_kind  = "DELTA"
    value_type   = "INT64"
    unit         = "1"
    display_name = "Wirepost delivery failures"

    labels {
      key         = "outcome"
      value_type  = "STRING"
      description = "failure (non-2xx answer) or error (timeout, DNS, TLS, connection)"
    }
  }

  label_extractors = {
    outcome = "EXTRACT(jsonPayload.outcome)"
  }
}

resource "google_logging_metric" "signups" {
  project     = var.project_id
  name        = "wirepost/signups"
  description = "Organizations created through POST /v1/signup."

  filter = join(" AND ", [
    "resource.type=\"cloud_run_revision\"",
    "resource.labels.service_name=\"${var.api_service_name}\"",
    "jsonPayload.event=\"org.signup\"",
  ])

  metric_descriptor {
    metric_kind  = "DELTA"
    value_type   = "INT64"
    unit         = "1"
    display_name = "Wirepost signups"
  }
}

# ---------------------------------------------------------------------------
# Uptime check
# ---------------------------------------------------------------------------

resource "google_monitoring_uptime_check_config" "api" {
  project      = var.project_id
  display_name = "wirepost-api ${var.environment} /healthz"
  timeout      = "10s"
  period       = "60s"
  checker_type = "STATIC_IP_CHECKERS"

  http_check {
    path           = "/healthz"
    port           = 443
    use_ssl        = true
    validate_ssl   = true
    request_method = "GET"

    accepted_response_status_codes {
      status_class = "STATUS_CLASS_2XX"
    }
  }

  monitored_resource {
    type = "uptime_url"
    labels = {
      project_id = var.project_id
      host       = var.api_host
    }
  }
}

# ---------------------------------------------------------------------------
# Alert policies
# ---------------------------------------------------------------------------

resource "google_monitoring_alert_policy" "api_uptime" {
  project               = var.project_id
  display_name          = "[${var.environment}] API health check failing"
  combiner              = "OR"
  severity              = "CRITICAL"
  notification_channels = local.channels
  user_labels           = var.labels

  conditions {
    display_name = "Uptime check failing from 2+ regions"

    condition_threshold {
      filter          = "metric.type=\"monitoring.googleapis.com/uptime_check/check_passed\" AND metric.label.check_id=\"${google_monitoring_uptime_check_config.api.uptime_check_id}\" AND resource.type=\"uptime_url\""
      comparison      = "COMPARISON_GT"
      threshold_value = 1
      duration        = "120s"

      aggregations {
        alignment_period     = "1200s"
        per_series_aligner   = "ALIGN_NEXT_OLDER"
        cross_series_reducer = "REDUCE_COUNT_FALSE"
        group_by_fields      = ["resource.label.*"]
      }

      trigger {
        count = 1
      }
    }
  }

  documentation {
    mime_type = "text/markdown"
    subject   = "Wirepost ${var.environment}: API /healthz failing"
    content   = <<-EOT
      The public API does not answer `/healthz` with a 2xx.

      1. `gcloud run services describe ${var.api_service_name} --region ${var.region}` and check the latest revision is Ready.
      2. Look at the revision logs for crash loops or failed startup probes.
      3. Roll back with `gcloud run services update-traffic ${var.api_service_name} --to-revisions <previous>=100`.
    EOT
  }

  alert_strategy {
    auto_close = "1800s"
  }
}

resource "google_monitoring_alert_policy" "api_5xx_ratio" {
  project               = var.project_id
  display_name          = "[${var.environment}] API 5xx ratio above ${var.api_5xx_ratio_threshold * 100}%"
  combiner              = "OR"
  severity              = "ERROR"
  notification_channels = local.channels
  user_labels           = var.labels

  conditions {
    display_name = "5xx / all requests over 5 minutes"

    condition_prometheus_query_language {
      # The second clause ignores the ratio when traffic is too low to mean anything.
      query               = <<-EOT
        (sum(rate(${local.api_5xx}[5m])) / sum(rate(${local.api_requests}[5m]))) > ${var.api_5xx_ratio_threshold}
        and
        sum(rate(${local.api_requests}[5m])) > ${var.api_min_rps_for_ratio}
      EOT
      duration            = "300s"
      evaluation_interval = "60s"
      alert_rule          = "Api5xxRatio"
    }
  }

  documentation {
    mime_type = "text/markdown"
    subject   = "Wirepost ${var.environment}: API 5xx ratio high"
    content   = <<-EOT
      More than ${var.api_5xx_ratio_threshold * 100}% of API requests fail with 5xx.

      Usual causes: database saturation (check the Cloud SQL CPU alert and connection count),
      Pub/Sub publish errors, or a bad release. Check error logs:
      `resource.type="cloud_run_revision" resource.labels.service_name="${var.api_service_name}" severity>=ERROR`.
    EOT
  }

  alert_strategy {
    auto_close = "1800s"
  }
}

resource "google_monitoring_alert_policy" "dispatcher_latency" {
  project               = var.project_id
  display_name          = "[${var.environment}] Dispatcher p95 latency above ${var.dispatcher_p95_ms} ms"
  combiner              = "OR"
  severity              = "WARNING"
  notification_channels = local.channels
  user_labels           = var.labels

  conditions {
    display_name = "p95 request latency"

    condition_threshold {
      filter          = "metric.type=\"run.googleapis.com/request_latencies\" AND resource.type=\"cloud_run_revision\" AND resource.label.service_name=\"${var.dispatcher_service_name}\""
      comparison      = "COMPARISON_GT"
      threshold_value = var.dispatcher_p95_ms
      duration        = "600s"

      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_PERCENTILE_95"
        cross_series_reducer = "REDUCE_MAX"
      }

      trigger {
        count = 1
      }
    }
  }

  documentation {
    mime_type = "text/markdown"
    subject   = "Wirepost ${var.environment}: dispatcher slow"
    content   = <<-EOT
      Push requests to the dispatcher are slow. Each request waits for a customer endpoint,
      so a few slow customers can hold instances busy. Check `wirepost.delivery.duration` by
      endpoint, the instance count against max instances, and NAT port allocation errors.
    EOT
  }

  alert_strategy {
    auto_close = "1800s"
  }
}

resource "google_monitoring_alert_policy" "dead_letters" {
  project               = var.project_id
  display_name          = "[${var.environment}] Messages in the delivery dead-letter queue"
  combiner              = "OR"
  severity              = "ERROR"
  notification_channels = local.channels
  user_labels           = var.labels

  conditions {
    display_name = "Undelivered DLQ messages > 0"

    condition_threshold {
      filter          = "metric.type=\"pubsub.googleapis.com/subscription/num_undelivered_messages\" AND resource.type=\"pubsub_subscription\" AND resource.label.subscription_id=\"${var.dlq_subscription_name}\""
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      duration        = "0s"

      aggregations {
        alignment_period   = "60s"
        per_series_aligner = "ALIGN_MAX"
      }

      trigger {
        count = 1
      }
    }
  }

  documentation {
    mime_type = "text/markdown"
    subject   = "Wirepost ${var.environment}: dead-lettered deliveries"
    content   = <<-EOT
      The dispatcher answered 5xx to the same push message ${var.max_delivery_attempts} times, so Pub/Sub
      moved it to the dead-letter topic. Webhook failures never cause this (they are rescheduled
      in Postgres); it points at an internal error.

      Inspect: `gcloud pubsub subscriptions pull ${var.dlq_subscription_name} --limit 10`.
      After fixing the cause, retry the delivery IDs with `POST /v1/deliveries/{id}/retry`.
    EOT
  }

  alert_strategy {
    auto_close = "3600s"
  }
}

resource "google_monitoring_alert_policy" "push_backlog" {
  project               = var.project_id
  display_name          = "[${var.environment}] Delivery queue backlog older than ${var.backlog_age_seconds}s"
  combiner              = "OR"
  severity              = "WARNING"
  notification_channels = local.channels
  user_labels           = var.labels

  conditions {
    display_name = "Oldest unacked message age"

    condition_threshold {
      filter          = "metric.type=\"pubsub.googleapis.com/subscription/oldest_unacked_message_age\" AND resource.type=\"pubsub_subscription\" AND resource.label.subscription_id=\"${var.push_subscription_name}\""
      comparison      = "COMPARISON_GT"
      threshold_value = var.backlog_age_seconds
      duration        = "300s"

      aggregations {
        alignment_period   = "60s"
        per_series_aligner = "ALIGN_MAX"
      }

      trigger {
        count = 1
      }
    }
  }

  documentation {
    mime_type = "text/markdown"
    subject   = "Wirepost ${var.environment}: deliveries are queuing up"
    content   = "The dispatcher is not keeping up with the push subscription. Check max instances, Cloud SQL load and dispatcher errors."
  }

  alert_strategy {
    auto_close = "1800s"
  }
}

resource "google_monitoring_alert_policy" "sql_cpu" {
  project               = var.project_id
  display_name          = "[${var.environment}] Cloud SQL CPU above ${var.sql_cpu_threshold * 100}%"
  combiner              = "OR"
  severity              = "WARNING"
  notification_channels = local.channels
  user_labels           = var.labels

  conditions {
    display_name = "CPU utilization"

    condition_threshold {
      filter          = "metric.type=\"cloudsql.googleapis.com/database/cpu/utilization\" AND resource.type=\"cloudsql_database\" AND resource.label.database_id=\"${local.sql_database_id}\""
      comparison      = "COMPARISON_GT"
      threshold_value = var.sql_cpu_threshold
      duration        = "600s"

      aggregations {
        alignment_period   = "300s"
        per_series_aligner = "ALIGN_MEAN"
      }

      trigger {
        count = 1
      }
    }
  }

  documentation {
    mime_type = "text/markdown"
    subject   = "Wirepost ${var.environment}: database CPU high"
    content   = "Open Query Insights for ${var.sql_instance_name} and look for the top queries by load. Scale the tier if load is organic."
  }

  alert_strategy {
    auto_close = "1800s"
  }
}

resource "google_monitoring_alert_policy" "signup_rate" {
  project               = var.project_id
  display_name          = "[${var.environment}] Signup rate above ${var.signup_threshold} per 10 minutes"
  combiner              = "OR"
  severity              = "WARNING"
  notification_channels = local.channels
  user_labels           = var.labels

  conditions {
    display_name = "Signups per 10 minutes"

    condition_threshold {
      filter          = "metric.type=\"logging.googleapis.com/user/${google_logging_metric.signups.name}\" AND resource.type=\"cloud_run_revision\""
      comparison      = "COMPARISON_GT"
      threshold_value = var.signup_threshold
      duration        = "0s"

      aggregations {
        alignment_period     = "600s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }

      trigger {
        count = 1
      }
    }
  }

  documentation {
    mime_type = "text/markdown"
    subject   = "Wirepost ${var.environment}: unusual signup volume"
    content   = <<-EOT
      Signups are far above normal, which usually means scripted account creation.
      Check the source IPs in logs with `jsonPayload.event="org.signup"`, then tighten
      the signup rate limit or block the offending ranges.
    EOT
  }

  alert_strategy {
    auto_close = "3600s"
  }
}

# ---------------------------------------------------------------------------
# Dashboard
# ---------------------------------------------------------------------------

resource "google_monitoring_dashboard" "main" {
  project = var.project_id

  dashboard_json = templatefile("${path.module}/dashboard.json.tftpl", {
    environment          = var.environment
    api_service          = var.api_service_name
    dispatcher_service   = var.dispatcher_service_name
    push_subscription    = var.push_subscription_name
    dlq_subscription     = var.dlq_subscription_name
    sql_database_id      = local.sql_database_id
    delivery_failures    = google_logging_metric.delivery_failures.name
    signups              = google_logging_metric.signups.name
    uptime_check_id      = google_monitoring_uptime_check_config.api.uptime_check_id
    api_5xx_alert_policy = google_monitoring_alert_policy.api_5xx_ratio.name
  })
}
