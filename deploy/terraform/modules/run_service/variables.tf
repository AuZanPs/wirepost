variable "project_id" {
  description = "Google Cloud project ID."
  type        = string
}

variable "region" {
  description = "Cloud Run region."
  type        = string
}

variable "name" {
  description = "Service name."
  type        = string
}

variable "description" {
  description = "Service description."
  type        = string
  default     = null
}

variable "image" {
  description = "Image used on first create. CI replaces it on every deploy and Terraform ignores later changes."
  type        = string
}

variable "args" {
  description = "Arguments passed to the image entrypoint (the wirepost subcommand)."
  type        = list(string)
}

variable "container_port" {
  description = "Port the application listens on ($PORT)."
  type        = number
  default     = 8080
}

variable "env" {
  description = "Plain environment variables."
  type        = map(string)
  default     = {}
}

variable "secret_env" {
  description = "Environment variables read from Secret Manager, keyed by variable name."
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

variable "network_tags" {
  description = "Network tags applied to the service's VPC interface (for firewall rules)."
  type        = list(string)
  default     = []
}

variable "vpc_egress" {
  description = "ALL_TRAFFIC routes every request through the VPC (and Cloud NAT). PRIVATE_RANGES_ONLY routes only RFC 1918 traffic."
  type        = string
  default     = "ALL_TRAFFIC"

  validation {
    condition     = contains(["ALL_TRAFFIC", "PRIVATE_RANGES_ONLY"], var.vpc_egress)
    error_message = "vpc_egress must be ALL_TRAFFIC or PRIVATE_RANGES_ONLY."
  }
}

variable "ingress" {
  description = "INGRESS_TRAFFIC_ALL, INGRESS_TRAFFIC_INTERNAL_ONLY or INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER."
  type        = string
  default     = "INGRESS_TRAFFIC_ALL"

  validation {
    condition     = contains(["INGRESS_TRAFFIC_ALL", "INGRESS_TRAFFIC_INTERNAL_ONLY", "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"], var.ingress)
    error_message = "Unknown ingress setting."
  }
}

variable "allow_unauthenticated" {
  description = "Grant roles/run.invoker to allUsers."
  type        = bool
  default     = false
}

variable "invoker_members" {
  description = "IAM members granted roles/run.invoker on this service."
  type        = list(string)
  default     = []
}

variable "custom_audiences" {
  description = "Extra OIDC audiences Cloud Run accepts besides the service URL."
  type        = list(string)
  default     = []
}

variable "min_instances" {
  description = "Minimum instances (0 scales to zero)."
  type        = number
  default     = 0
}

variable "max_instances" {
  description = "Maximum instances. Bounds Cloud SQL connections and cost."
  type        = number
  default     = 10
}

variable "cpu" {
  description = "CPU limit of the application container."
  type        = string
  default     = "1"
}

variable "memory" {
  description = "Memory limit of the application container."
  type        = string
  default     = "512Mi"
}

variable "concurrency" {
  description = "Maximum concurrent requests per instance."
  type        = number
  default     = 80
}

variable "request_timeout" {
  description = "Request timeout."
  type        = string
  default     = "60s"
}

variable "cpu_idle" {
  description = "true bills CPU only while serving requests; false keeps CPU allocated (needed for steady background work and telemetry flushing)."
  type        = bool
  default     = true
}

variable "startup_cpu_boost" {
  description = "Give extra CPU during startup."
  type        = bool
  default     = true
}

variable "health_path" {
  description = "Path used by startup and liveness probes."
  type        = string
  default     = "/healthz"
}

variable "otel_collector" {
  description = "OpenTelemetry Collector sidecar. Null disables it."
  type = object({
    image                 = string
    config_secret         = string
    config_secret_version = optional(string, "latest")
    cpu                   = optional(string, "0.5")
    memory                = optional(string, "256Mi")
    env                   = optional(map(string), {})
  })
  default = null
}

variable "deletion_protection" {
  description = "Block terraform destroy of the service."
  type        = bool
  default     = true
}

variable "labels" {
  description = "Labels applied to the service and its revisions."
  type        = map(string)
  default     = {}
}
