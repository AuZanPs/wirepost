output "dashboard_id" {
  description = "Monitoring dashboard resource ID."
  value       = google_monitoring_dashboard.main.id
}

output "uptime_check_id" {
  description = "Uptime check ID."
  value       = google_monitoring_uptime_check_config.api.uptime_check_id
}

output "notification_channel_ids" {
  description = "Notification channels attached to alerts."
  value       = local.channels
}
