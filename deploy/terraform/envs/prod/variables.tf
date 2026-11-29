variable "project_id" {
  description = "Google Cloud project for this environment."
  type        = string
}

variable "region" {
  description = "Primary region."
  type        = string
  default     = "asia-southeast2"
}

variable "alert_email" {
  description = "Email that receives alert notifications."
  type        = string
  default     = null
}

variable "state_bucket" {
  description = "Name of the Terraform state bucket (same as in backend.hcl)."
  type        = string
  default     = null
}

variable "public_url" {
  description = "Public base URL (custom domain). Null uses the Cloud Run URL."
  type        = string
  default     = null
}

variable "bootstrap_image" {
  description = "Image used only when Cloud Run resources are first created."
  type        = string
  default     = "us-docker.pkg.dev/cloudrun/container/hello"
}

variable "db_password_version" {
  description = "Increment to rotate the database password."
  type        = number
  default     = 1
}

variable "token_secret_version" {
  description = "Increment to rotate WIREPOST_TOKEN_SECRET."
  type        = number
  default     = 1
}

variable "billing_provider" {
  description = "none or dodo. Add the Dodo secret versions before switching to dodo."
  type        = string
  default     = "none"
}

variable "dodo_environment" {
  description = "Dodo Payments environment: test_mode or live_mode."
  type        = string
  default     = "test_mode"
}

variable "dodo_products" {
  description = "Dodo Payments product IDs."
  type = object({
    starter_monthly = optional(string, "")
    starter_yearly  = optional(string, "")
    growth_monthly  = optional(string, "")
    growth_yearly   = optional(string, "")
  })
  default = {}
}
