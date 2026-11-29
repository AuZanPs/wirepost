variable "project_id" {
  description = "Google Cloud project ID."
  type        = string
}

variable "region" {
  description = "Cloud Run region."
  type        = string
}

variable "name" {
  description = "Job name."
  type        = string
}

variable "image" {
  description = "Image used on first create. CI replaces it on every deploy."
  type        = string
}

variable "args" {
  description = "Arguments passed to the image entrypoint."
  type        = list(string)
}

variable "env" {
  description = "Plain environment variables."
  type        = map(string)
  default     = {}
}

variable "secret_env" {
  description = "Environment variables read from Secret Manager."
  type = map(object({
    secret  = string
    version = optional(string, "latest")
  }))
  default = {}
}

variable "service_account_email" {
  description = "Runtime service account."
  type        = string
}

variable "cloudsql_instances" {
  description = "Cloud SQL connection names to mount under /cloudsql."
  type        = list(string)
  default     = []
}

variable "network" {
  description = "VPC network for Direct VPC egress."
  type        = string
}

variable "subnetwork" {
  description = "Subnetwork for Direct VPC egress."
  type        = string
}

variable "vpc_egress" {
  description = "ALL_TRAFFIC or PRIVATE_RANGES_ONLY."
  type        = string
  default     = "PRIVATE_RANGES_ONLY"
}

variable "cpu" {
  description = "CPU limit."
  type        = string
  default     = "1"
}

variable "memory" {
  description = "Memory limit."
  type        = string
  default     = "512Mi"
}

variable "timeout" {
  description = "Maximum run time of one task."
  type        = string
  default     = "600s"
}

variable "max_retries" {
  description = "Retries of a failed task. Migrations should be idempotent; keep this low."
  type        = number
  default     = 1
}

variable "deletion_protection" {
  description = "Block terraform destroy of the job."
  type        = bool
  default     = true
}

variable "labels" {
  description = "Labels applied to the job."
  type        = map(string)
  default     = {}
}
