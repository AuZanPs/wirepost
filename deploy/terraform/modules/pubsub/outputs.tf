output "topic_id" {
  description = "Delivery topic ID."
  value       = google_pubsub_topic.deliveries.id
}

output "topic_name" {
  description = "Delivery topic name."
  value       = google_pubsub_topic.deliveries.name
}

output "dead_letter_topic_name" {
  description = "Dead-letter topic name."
  value       = google_pubsub_topic.dead_letter.name
}

output "push_subscription_name" {
  description = "Push subscription name."
  value       = google_pubsub_subscription.push.name
}

output "dead_letter_subscription_name" {
  description = "Pull subscription on the dead-letter topic."
  value       = google_pubsub_subscription.dead_letter.name
}
