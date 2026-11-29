/**
 * Delivery queue.
 *
 * The API publishes {"deliveryId": "..."} to the topic. A push subscription
 * calls the dispatcher with an OIDC token. Messages the dispatcher keeps
 * rejecting (5xx) move to the dead-letter topic after max_delivery_attempts,
 * where a pull subscription keeps them for inspection and alerting.
 */

# Makes sure the Pub/Sub service agent exists before we grant it roles.
resource "google_project_service_identity" "pubsub" {
  provider = google-beta

  project = var.project_id
  service = "pubsub.googleapis.com"
}

locals {
  pubsub_agent = "serviceAccount:${google_project_service_identity.pubsub.email}"
}

resource "google_pubsub_topic" "deliveries" {
  project = var.project_id
  name    = var.topic_name
  labels  = var.labels

  message_retention_duration = var.topic_message_retention

  message_storage_policy {
    allowed_persistence_regions = var.allowed_persistence_regions
  }
}

resource "google_pubsub_topic" "dead_letter" {
  project = var.project_id
  name    = "${var.topic_name}-dlq"
  labels  = var.labels

  message_storage_policy {
    allowed_persistence_regions = var.allowed_persistence_regions
  }
}

# A topic without subscriptions drops messages, so the DLQ needs one.
resource "google_pubsub_subscription" "dead_letter" {
  project = var.project_id
  name    = "${var.topic_name}-dlq-sub"
  topic   = google_pubsub_topic.dead_letter.id
  labels  = var.labels

  ack_deadline_seconds       = 60
  message_retention_duration = "604800s"
  retain_acked_messages      = false

  expiration_policy {
    ttl = ""
  }
}

resource "google_pubsub_subscription" "push" {
  project = var.project_id
  name    = "${var.topic_name}-push"
  topic   = google_pubsub_topic.deliveries.id
  labels  = var.labels

  ack_deadline_seconds       = var.ack_deadline_seconds
  message_retention_duration = var.subscription_message_retention

  push_config {
    push_endpoint = var.push_endpoint

    oidc_token {
      service_account_email = var.push_service_account_email
      audience              = var.push_audience
    }

    attributes = {
      x-goog-version = "v1"
    }
  }

  retry_policy {
    minimum_backoff = var.retry_minimum_backoff
    maximum_backoff = var.retry_maximum_backoff
  }

  dead_letter_policy {
    dead_letter_topic     = google_pubsub_topic.dead_letter.id
    max_delivery_attempts = var.max_delivery_attempts
  }

  expiration_policy {
    ttl = ""
  }

  depends_on = [
    google_pubsub_topic_iam_member.agent_dlq_publisher,
  ]
}

# Dead-lettering requires the service agent to publish to the DLQ topic and to
# acknowledge (subscribe on) the source subscription.
resource "google_pubsub_topic_iam_member" "agent_dlq_publisher" {
  project = var.project_id
  topic   = google_pubsub_topic.dead_letter.name
  role    = "roles/pubsub.publisher"
  member  = local.pubsub_agent
}

resource "google_pubsub_subscription_iam_member" "agent_push_subscriber" {
  project      = var.project_id
  subscription = google_pubsub_subscription.push.name
  role         = "roles/pubsub.subscriber"
  member       = local.pubsub_agent
}

# The service agent mints the OIDC token for push requests. Projects created
# after April 2021 do not need this binding, older ones do; it is scoped to the
# push identity only.
resource "google_service_account_iam_member" "agent_token_creator" {
  service_account_id = "projects/${var.project_id}/serviceAccounts/${var.push_service_account_email}"
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = local.pubsub_agent
}

resource "google_pubsub_topic_iam_member" "publishers" {
  for_each = toset(var.publisher_members)

  project = var.project_id
  topic   = google_pubsub_topic.deliveries.name
  role    = "roles/pubsub.publisher"
  member  = each.value
}
