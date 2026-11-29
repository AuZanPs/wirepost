variable "project_id" {
  description = "Google Cloud project ID."
  type        = string
}

variable "region" {
  description = "Region of the Cloud SQL instance."
  type        = string
}

variable "instance_name" {
  description = "Cloud SQL instance name."
  type        = string
  default     = "wirepost-pg"
}

variable "network_id" {
  description = "VPC network ID with private services access configured."
  type        = string
}

variable "tier" {
  description = "Machine tier, e.g. db-custom-1-3840 (dedicated) or db-g1-small (shared core, staging only)."
  type        = string
  default     = "db-custom-1-3840"
}

variable "availability_type" {
  description = "REGIONAL (high availability, prod) or ZONAL (staging)."
  type        = string
  default     = "ZONAL"

  validation {
    condition     = contains(["REGIONAL", "ZONAL"], var.availability_type)
    error_message = "availability_type must be REGIONAL or ZONAL."
  }
}

variable "disk_size_gb" {
  description = "Initial SSD size in GB."
  type        = number
  default     = 10
}

variable "disk_autoresize_limit_gb" {
  description = "Upper bound for automatic storage growth in GB (0 means no limit)."
  type        = number
  default     = 100
}

variable "deletion_protection" {
  description = "Protect the instance from deletion, both in Terraform and in the Cloud SQL API."
  type        = bool
  default     = true
}

variable "backup_start_time" {
  description = "Daily backup window start (HH:MM, UTC). 18:00 UTC is 01:00 in Jakarta."
  type        = string
  default     = "18:00"
}

variable "backup_location" {
  description = "Multi-region or region for backups. Null keeps the default (closest multi-region)."
  type        = string
  default     = null
}

variable "retained_backups" {
  description = "Number of daily backups to keep."
  type        = number
  default     = 7
}

variable "transaction_log_retention_days" {
  description = "Days of WAL kept for point-in-time recovery (1-7 on the Enterprise edition)."
  type        = number
  default     = 7
}

variable "maintenance_window" {
  description = "Maintenance window (day 1-7 starting Monday, hour 0-23 UTC)."
  type = object({
    day  = number
    hour = number
  })
  default = {
    day  = 7
    hour = 19
  }
}

variable "slow_query_threshold_ms" {
  description = "Statements slower than this are logged."
  type        = number
  default     = 500
}

variable "max_connections" {
  description = "Override max_connections. Null keeps the tier default."
  type        = number
  default     = null
}

variable "database_name" {
  description = "Application database name."
  type        = string
  default     = "wirepost"
}

variable "user_name" {
  description = "Application database user."
  type        = string
  default     = "wirepost"
}

variable "password_version" {
  description = "Increment to rotate the application password. The new value is written to Cloud SQL and Secret Manager in one apply."
  type        = number
  default     = 1
}

variable "secret_prefix" {
  description = "Prefix for Secret Manager secret IDs."
  type        = string
  default     = "wirepost"
}

variable "secret_replica_locations" {
  description = "Regions that hold secret replicas. Empty means the instance region only."
  type        = list(string)
  default     = []
}

variable "labels" {
  description = "Labels applied to the instance and secrets."
  type        = map(string)
  default     = {}
}
