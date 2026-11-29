variable "project_id" {
  description = "Google Cloud project ID."
  type        = string
}

variable "region" {
  description = "Region of the services (used in runbook text)."
  type        = string
}

variable "environment" {
  description = "Environment name shown in alert and dashboard titles."
  type        = string
}

variable "api_service_name" {
  description = "Cloud Run service name of the API."
  type        = string
}

variable "api_host" {
  description = "Host name of the public API for the uptime check (no scheme)."
  type        = string
}

variable "dispatcher_service_name" {
  description = "Cloud Run service name of the dispatcher."
  type        = string
}

variable "push_subscription_name" {
  description = "Pub/Sub push subscription feeding the dispatcher."
  type        = string
}

variable "dlq_subscription_name" {
  description = "Pull subscription on the dead-letter topic."
  type        = string
}

variable "max_delivery_attempts" {
  description = "Pub/Sub delivery attempts before dead-lettering (used in runbook text)."
  type        = number
  default     = 10
}

variable "sql_instance_name" {
  description = "Cloud SQL instance name."
  type        = string
}

variable "notification_email" {
  description = "Email that receives alerts. Null creates alerts without a notification channel."
  type        = string
  default     = null
}

variable "api_5xx_ratio_threshold" {
  description = "Alert when this fraction of API requests returns 5xx."
  type        = number
  default     = 0.02
}

variable "api_min_rps_for_ratio" {
  description = "Ignore the 5xx ratio below this request rate (requests per second)."
  type        = number
  default     = 0.2
}

variable "dispatcher_p95_ms" {
  description = "Alert when dispatcher p95 request latency exceeds this many milliseconds."
  type        = number
  default     = 5000
}

variable "backlog_age_seconds" {
  description = "Alert when the oldest unacknowledged push message is older than this."
  type        = number
  default     = 600
}

variable "sql_cpu_threshold" {
  description = "Alert when Cloud SQL CPU utilization exceeds this fraction."
  type        = number
  default     = 0.8
}

variable "signup_threshold" {
  description = "Alert when more signups than this arrive within 10 minutes."
  type        = number
  default     = 25
}

variable "labels" {
  description = "User labels attached to alert policies."
  type        = map(string)
  default     = {}
}
