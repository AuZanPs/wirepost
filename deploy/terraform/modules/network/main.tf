/**
 * Network for Wirepost.
 *
 * - A custom-mode VPC with one regional subnet used by Cloud Run Direct VPC egress.
 * - Private services access so Cloud SQL gets a private IP only.
 * - Cloud NAT with reserved static IPs. Every outbound webhook leaves through
 *   these addresses, so customers can allowlist Wirepost on their firewalls.
 */

resource "google_compute_network" "this" {
  project                         = var.project_id
  name                            = var.name
  auto_create_subnetworks         = false
  routing_mode                    = "REGIONAL"
  delete_default_routes_on_create = false
}

resource "google_compute_subnetwork" "run" {
  project                  = var.project_id
  name                     = "${var.name}-run-${var.region}"
  region                   = var.region
  network                  = google_compute_network.this.id
  ip_cidr_range            = var.subnet_cidr
  private_ip_google_access = true
  stack_type               = "IPV4_ONLY"

  dynamic "log_config" {
    for_each = var.enable_flow_logs ? [1] : []
    content {
      aggregation_interval = "INTERVAL_5_MIN"
      flow_sampling        = 0.1
      metadata             = "INCLUDE_ALL_METADATA"
    }
  }
}

# Private services access (VPC peering with Google's service producer network).
resource "google_compute_global_address" "private_services" {
  project       = var.project_id
  name          = "${var.name}-private-services"
  purpose       = "VPC_PEERING"
  address_type  = "INTERNAL"
  prefix_length = var.private_services_prefix_length
  network       = google_compute_network.this.id
}

resource "google_service_networking_connection" "private_services" {
  network                 = google_compute_network.this.id
  service                 = "servicenetworking.googleapis.com"
  reserved_peering_ranges = [google_compute_global_address.private_services.name]

  # Removing the peering while Cloud SQL still uses it fails; abandon it instead
  # and let the project teardown clean it up.
  deletion_policy = "ABANDON"
}

# Static egress addresses published to customers.
resource "google_compute_address" "egress" {
  count = var.egress_ip_count

  project      = var.project_id
  name         = "${var.name}-egress-${count.index + 1}"
  region       = var.region
  address_type = "EXTERNAL"
  network_tier = "PREMIUM"
  # Customers allowlist these addresses, so releasing one is a customer-facing
  # change. Add addresses before removing old ones and announce both.
  description = "Source IP for outbound webhooks. Published to customers for allowlisting."
}

resource "google_compute_router" "this" {
  project = var.project_id
  name    = "${var.name}-router"
  region  = var.region
  network = google_compute_network.this.id
}

resource "google_compute_router_nat" "this" {
  project = var.project_id
  name    = "${var.name}-nat"
  region  = var.region
  router  = google_compute_router.this.name

  nat_ip_allocate_option             = "MANUAL_ONLY"
  nat_ips                            = google_compute_address.egress[*].self_link
  source_subnetwork_ip_ranges_to_nat = "LIST_OF_SUBNETWORKS"

  subnetwork {
    name                    = google_compute_subnetwork.run.id
    source_ip_ranges_to_nat = ["ALL_IP_RANGES"]
  }

  # Webhook fan-out opens many short connections to many hosts. Dynamic port
  # allocation lets busy instances grow their port share instead of failing
  # with OUT_OF_RESOURCES.
  enable_dynamic_port_allocation      = true
  enable_endpoint_independent_mapping = false
  min_ports_per_vm                    = var.nat_min_ports_per_vm
  max_ports_per_vm                    = var.nat_max_ports_per_vm

  tcp_established_idle_timeout_sec = 1200
  tcp_transitory_idle_timeout_sec  = 30
  tcp_time_wait_timeout_sec        = 120

  log_config {
    enable = true
    filter = "ERRORS_ONLY"
  }
}
