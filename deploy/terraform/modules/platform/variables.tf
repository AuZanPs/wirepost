variable "project_id" {
  description = "Google Cloud project for this environment."
  type        = string
}

variable "region" {
  description = "Primary region."
  type        = string
  default     = "asia-southeast2"
}

variable "environment" {
  description = "Environment name (staging, prod)."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,15}$", var.environment))
    error_message = "environment must be lowercase letters, digits and dashes."
  }
}

variable "labels" {
  description = "Extra labels for every labelled resource."
  type        = map(string)
  default     = {}
}

variable "bootstrap_image" {
  description = "Image used when services and the job are first created. CI owns the image afterwards."
  type        = string
  default     = "us-docker.pkg.dev/cloudrun/container/hello"
}

variable "otel_collector_image" {
  description = "OpenTelemetry Collector (contrib) image for the sidecar."
  type        = string
  default     = "otel/opentelemetry-collector-contrib:0.130.0"
}

variable "otel_collector_config" {
  description = "Collector configuration YAML (deploy/otel/collector-cloudrun.yaml)."
  type        = string
}

# Network ---------------------------------------------------------------------

variable "subnet_cidr" {
  description = "Subnet for Cloud Run Direct VPC egress."
  type        = string
  default     = "10.10.0.0/24"
}

variable "egress_ip_count" {
  description = "Static egress IPs customers allowlist."
  type        = number
  default     = 1
}

# Database --------------------------------------------------------------------

variable "db_tier" {
  description = "Cloud SQL machine tier."
  type        = string
}

variable "db_availability_type" {
  description = "REGIONAL for prod, ZONAL for staging."
  type        = string
}

variable "db_disk_size_gb" {
  description = "Initial Cloud SQL disk size."
  type        = number
  default     = 10
}

variable "db_retained_backups" {
  description = "Daily backups kept."
  type        = number
  default     = 7
}

variable "db_max_connections" {
  description = "Override Postgres max_connections. Null keeps the tier default."
  type        = number
  default     = null
}

variable "db_password_version" {
  description = "Increment to rotate the database password."
  type        = number
  default     = 1
}

variable "deletion_protection" {
  description = "Protect Cloud SQL, Cloud Run services and the job from deletion."
  type        = bool
  default     = true
}

# Services --------------------------------------------------------------------

variable "api" {
  description = "Sizing of the API service."
  type = object({
    min_instances = optional(number, 0)
    max_instances = optional(number, 10)
    cpu           = optional(string, "1")
    memory        = optional(string, "512Mi")
    concurrency   = optional(number, 80)
    cpu_idle      = optional(bool, true)
  })
  default = {}
}

variable "dispatcher" {
  description = "Sizing of the dispatcher service. Each request holds one outbound webhook call, so concurrency is the number of in-flight deliveries per instance."
  type = object({
    min_instances = optional(number, 0)
    max_instances = optional(number, 20)
    cpu           = optional(string, "1")
    memory        = optional(string, "512Mi")
    concurrency   = optional(number, 50)
    cpu_idle      = optional(bool, true)
  })
  default = {}
}

variable "public_url" {
  description = "Public base URL of the API (custom domain). Null uses the Cloud Run URL."
  type        = string
  default     = null
}

variable "log_level" {
  description = "Application log level."
  type        = string
  default     = "info"

  validation {
    condition     = contains(["debug", "info", "warn", "error"], var.log_level)
    error_message = "log_level must be debug, info, warn or error."
  }
}

variable "retention_days" {
  description = "Days of message and attempt history kept."
  type        = number
  default     = 30
}

variable "retry_schedule" {
  description = "Override WIREPOST_RETRY_SCHEDULE. Null keeps the application default."
  type        = string
  default     = null
}

variable "token_secret_version" {
  description = "Increment to rotate WIREPOST_TOKEN_SECRET."
  type        = number
  default     = 1
}

variable "pause_sweeper" {
  description = "Pause the every-minute sweep job."
  type        = bool
  default     = false
}

# Billing ---------------------------------------------------------------------

variable "billing_provider" {
  description = "none disables billing; dodo enables Dodo Payments. Add both Dodo secret versions before switching to dodo."
  type        = string
  default     = "none"

  validation {
    condition     = contains(["none", "dodo"], var.billing_provider)
    error_message = "billing_provider must be none or dodo."
  }
}

variable "dodo_environment" {
  description = "Dodo Payments environment."
  type        = string
  default     = "test_mode"

  validation {
    condition     = contains(["test_mode", "live_mode"], var.dodo_environment)
    error_message = "dodo_environment must be test_mode or live_mode."
  }
}

variable "dodo_products" {
  description = "Dodo Payments product IDs for each plan and billing period. Not secret."
  type = object({
    starter_monthly = optional(string, "")
    starter_yearly  = optional(string, "")
    growth_monthly  = optional(string, "")
    growth_yearly   = optional(string, "")
  })
  default = {}
}

# Observability ---------------------------------------------------------------

variable "alert_email" {
  description = "Email for alert notifications. Null creates alerts without notifications."
  type        = string
  default     = null
}

variable "signup_alert_threshold" {
  description = "Signups per 10 minutes that trigger the abuse alert."
  type        = number
  default     = 25
}

# CI/CD -----------------------------------------------------------------------

variable "github_repository" {
  description = "GitHub repository allowed to federate."
  type        = string
  default     = "AuZanPs/wirepost"
}

variable "github_environment" {
  description = "Restrict federation to one GitHub deployment environment (e.g. production). Null allows any workflow in the repository."
  type        = string
  default     = null
}

variable "deployer_principal_filter" {
  description = "Principal-set filter for the deployer, e.g. attribute.ref/refs/heads/main."
  type        = string
  default     = "attribute.ref/refs/heads/main"
}

variable "create_planner" {
  description = "Create a read-only planner identity for pull request plans."
  type        = bool
  default     = false
}

variable "state_bucket" {
  description = "Terraform state bucket (for the planner's lock access)."
  type        = string
  default     = null
}
