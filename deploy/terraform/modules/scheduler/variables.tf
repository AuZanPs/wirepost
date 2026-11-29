variable "project_id" {
  description = "Google Cloud project ID."
  type        = string
}

variable "region" {
  description = "Cloud Scheduler region."
  type        = string
}

variable "name" {
  description = "Job name."
  type        = string
  default     = "wirepost-sweep"
}

variable "description" {
  description = "Job description."
  type        = string
  default     = "Re-enqueue due webhook retries and apply retention."
}

variable "schedule" {
  description = "Cron schedule (UTC)."
  type        = string
  default     = "* * * * *"
}

variable "attempt_deadline" {
  description = "How long Scheduler waits for the sweep to answer."
  type        = string
  default     = "120s"
}

variable "paused" {
  description = "Pause the job without deleting it."
  type        = bool
  default     = false
}

variable "target_url" {
  description = "Full URL of the sweep endpoint."
  type        = string
}

variable "service_account_email" {
  description = "Identity whose OIDC token Scheduler attaches."
  type        = string
}

variable "audience" {
  description = "OIDC audience accepted by the target service."
  type        = string
}
