/**
 * Delivery pipeline plumbing:
 *
 * - Artifact Registry Docker repository with immutable tags and cleanup.
 * - Workload Identity Federation for GitHub Actions. No service account keys
 *   exist; GitHub's OIDC token is exchanged for short-lived credentials, and
 *   only tokens from one repository are accepted.
 * - A deployer identity that can push images and roll out Cloud Run, and an
 *   optional read-only planner identity for `terraform plan` on pull requests.
 */

data "google_project" "this" {
  project_id = var.project_id
}

locals {
  repository_url = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.docker.repository_id}"

  base_condition = "assertion.repository == \"${var.github_repository}\""
  attribute_condition = var.github_environment == null ? local.base_condition : join(" && ", [
    local.base_condition,
    "assertion.environment == \"${var.github_environment}\"",
  ])

  pool_principal_set = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}"
}

resource "google_artifact_registry_repository" "docker" {
  project       = var.project_id
  location      = var.region
  repository_id = var.repository_id
  description   = "Wirepost container images"
  format        = "DOCKER"
  labels        = var.labels

  docker_config {
    immutable_tags = true
  }

  cleanup_policy_dry_run = false

  cleanup_policies {
    id     = "keep-recent"
    action = "KEEP"

    most_recent_versions {
      keep_count = var.keep_image_count
    }
  }

  cleanup_policies {
    id     = "delete-untagged"
    action = "DELETE"

    condition {
      tag_state  = "UNTAGGED"
      older_than = "604800s" # 7 days
    }
  }

  cleanup_policies {
    id     = "delete-old"
    action = "DELETE"

    condition {
      tag_state  = "ANY"
      older_than = "7776000s" # 90 days
    }
  }
}

resource "google_iam_workload_identity_pool" "github" {
  project                   = var.project_id
  workload_identity_pool_id = var.pool_id
  display_name              = "GitHub Actions"
  description               = "OIDC federation for ${var.github_repository}"
}

resource "google_iam_workload_identity_pool_provider" "github" {
  project                            = var.project_id
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = var.provider_id
  display_name                       = "GitHub OIDC"
  description                        = "Accepts tokens from ${var.github_repository} only"

  attribute_mapping = {
    "google.subject"             = "assertion.sub"
    "attribute.repository"       = "assertion.repository"
    "attribute.repository_owner" = "assertion.repository_owner"
    "attribute.ref"              = "assertion.ref"
    "attribute.event_name"       = "assertion.event_name"
    "attribute.actor"            = "assertion.actor"
  }

  # Rejects every token that is not from this repository (and, when set, this
  # GitHub deployment environment) before any IAM binding is evaluated.
  attribute_condition = local.attribute_condition

  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}

# Deployer: pushes images and rolls out Cloud Run. It cannot change IAM,
# networking, data or secrets; Terraform applies are run by an administrator.
resource "google_service_account" "deployer" {
  project      = var.project_id
  account_id   = var.deployer_account_id
  display_name = "Wirepost CI deployer"
  description  = "Used by GitHub Actions through Workload Identity Federation"
}

resource "google_service_account_iam_member" "deployer_wif" {
  service_account_id = google_service_account.deployer.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "${local.pool_principal_set}/${var.deployer_principal_filter}"
}

resource "google_project_iam_member" "deployer" {
  for_each = toset([
    "roles/run.developer",
    "roles/logging.viewer",
  ])

  project = var.project_id
  role    = each.value
  member  = google_service_account.deployer.member
}

resource "google_artifact_registry_repository_iam_member" "deployer_writer" {
  project    = var.project_id
  location   = google_artifact_registry_repository.docker.location
  repository = google_artifact_registry_repository.docker.name
  role       = "roles/artifactregistry.writer"
  member     = google_service_account.deployer.member
}

# Planner: read-only identity for `terraform plan` on pull requests. It can
# take the state lock but cannot change any resource.
resource "google_service_account" "planner" {
  count = var.create_planner ? 1 : 0

  project      = var.project_id
  account_id   = var.planner_account_id
  display_name = "Wirepost Terraform planner"
  description  = "Read-only identity for terraform plan in pull requests"
}

resource "google_service_account_iam_member" "planner_wif" {
  count = var.create_planner ? 1 : 0

  service_account_id = google_service_account.planner[0].name
  role               = "roles/iam.workloadIdentityUser"
  member             = "${local.pool_principal_set}/attribute.event_name/pull_request"
}

resource "google_project_iam_member" "planner" {
  for_each = var.create_planner ? toset([
    "roles/viewer",
    "roles/iam.securityReviewer",
  ]) : toset([])

  project = var.project_id
  role    = each.value
  member  = google_service_account.planner[0].member
}

resource "google_storage_bucket_iam_member" "planner_state" {
  count = var.create_planner && var.state_bucket != null ? 1 : 0

  bucket = var.state_bucket
  role   = "roles/storage.objectUser"
  member = google_service_account.planner[0].member
}
