variable "project_id" {
  description = "Google Cloud project ID."
  type        = string
}

variable "topic_name" {
  description = "Delivery topic name. The DLQ topic and subscriptions are derived from it."
  type        = string
  default     = "wirepost-deliveries"
}

variable "allowed_persistence_regions" {
  description = "Regions where Pub/Sub may store messages (data residency)."
  type        = list(string)
}

variable "topic_message_retention" {
  description = "How long the topic keeps messages for seek/replay."
  type        = string
  default     = "86400s"
}

variable "subscription_message_retention" {
  description = "How long unacknowledged messages are kept on the push subscription."
  type        = string
  default     = "604800s"
}

variable "push_endpoint" {
  description = "HTTPS endpoint the push subscription calls (dispatcher /internal/pubsub/push)."
  type        = string
}

variable "push_service_account_email" {
  description = "Service account whose OIDC token is attached to push requests."
  type        = string
}

variable "push_audience" {
  description = "Audience of the OIDC token. Must be accepted by the dispatcher service (custom audience)."
  type        = string
}

variable "ack_deadline_seconds" {
  description = "Time the dispatcher has to answer a push request. Must exceed the webhook timeout."
  type        = number
  default     = 60
}

variable "retry_minimum_backoff" {
  description = "Minimum backoff between redeliveries after a 5xx from the dispatcher."
  type        = string
  default     = "10s"
}

variable "retry_maximum_backoff" {
  description = "Maximum backoff between redeliveries."
  type        = string
  default     = "600s"
}

variable "max_delivery_attempts" {
  description = "Push attempts before a message moves to the dead-letter topic."
  type        = number
  default     = 10

  validation {
    condition     = var.max_delivery_attempts >= 5 && var.max_delivery_attempts <= 100
    error_message = "Pub/Sub allows 5 to 100 delivery attempts."
  }
}

variable "publisher_members" {
  description = "IAM members allowed to publish to the delivery topic, e.g. serviceAccount:api@..."
  type        = list(string)
  default     = []
}

variable "labels" {
  description = "Labels applied to topics and subscriptions."
  type        = map(string)
  default     = {}
}
