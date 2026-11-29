variable "project_id" {
  description = "Google Cloud project ID."
  type        = string
}

variable "region" {
  description = "Region for the subnet, router and NAT."
  type        = string
}

variable "name" {
  description = "Name prefix for network resources."
  type        = string
  default     = "wirepost"
}

variable "subnet_cidr" {
  description = "CIDR of the subnet used by Cloud Run Direct VPC egress. Cloud Run needs at least a /26; a /24 leaves room for scale-out."
  type        = string
  default     = "10.10.0.0/24"
}

variable "private_services_prefix_length" {
  description = "Prefix length of the range reserved for private services access (Cloud SQL)."
  type        = number
  default     = 20
}

variable "egress_ip_count" {
  description = "Number of static egress IPs attached to Cloud NAT."
  type        = number
  default     = 1

  validation {
    condition     = var.egress_ip_count >= 1 && var.egress_ip_count <= 4
    error_message = "egress_ip_count must be between 1 and 4."
  }
}

variable "nat_min_ports_per_vm" {
  description = "Minimum NAT ports per instance (power of two)."
  type        = number
  default     = 256
}

variable "nat_max_ports_per_vm" {
  description = "Maximum NAT ports per instance with dynamic port allocation (power of two)."
  type        = number
  default     = 16384
}

variable "enable_flow_logs" {
  description = "Enable sampled VPC flow logs on the Cloud Run subnet."
  type        = bool
  default     = false
}
