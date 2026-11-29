variable "project_id" {
  description = "Google Cloud project ID."
  type        = string
}

variable "region" {
  description = "Artifact Registry location."
  type        = string
}

variable "repository_id" {
  description = "Artifact Registry repository ID."
  type        = string
  default     = "wirepost"
}

variable "keep_image_count" {
  description = "Most recent image versions that cleanup never deletes."
  type        = number
  default     = 20
}

variable "github_repository" {
  description = "GitHub repository (owner/name) allowed to federate."
  type        = string
  default     = "AuZanPs/wirepost"

  validation {
    condition     = can(regex("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$", var.github_repository))
    error_message = "github_repository must look like owner/name."
  }
}

variable "github_environment" {
  description = "If set, only workflow jobs running in this GitHub deployment environment can federate (e.g. production)."
  type        = string
  default     = null
}

variable "pool_id" {
  description = "Workload identity pool ID. Deleted pools are kept for 30 days, so pick a new ID after a destroy."
  type        = string
  default     = "github"
}

variable "provider_id" {
  description = "Workload identity pool provider ID."
  type        = string
  default     = "github-actions"
}

variable "deployer_account_id" {
  description = "Account ID of the deployer service account."
  type        = string
  default     = "wirepost-deployer"
}

variable "deployer_principal_filter" {
  description = "Principal-set attribute path allowed to impersonate the deployer, e.g. attribute.ref/refs/heads/main."
  type        = string
  default     = "attribute.ref/refs/heads/main"
}

variable "create_planner" {
  description = "Create the read-only planner service account for pull request plans."
  type        = bool
  default     = false
}

variable "planner_account_id" {
  description = "Account ID of the planner service account."
  type        = string
  default     = "wirepost-planner"
}

variable "state_bucket" {
  description = "Terraform state bucket the planner may lock. Null skips the binding."
  type        = string
  default     = null
}

variable "labels" {
  description = "Labels applied to the repository."
  type        = map(string)
  default     = {}
}
