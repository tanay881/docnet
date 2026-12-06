output "bucket_name" {
  description = "S3 bucket used for DocNet profile images."
  value       = aws_s3_bucket.images.id
}

output "bucket_region" {
  description = "Region containing the DocNet image bucket."
  value       = var.aws_region
}

output "image_base_url" {
  description = "Set S3_PUBLIC_BASE_URL to this CloudFront URL."
  value       = "https://${aws_cloudfront_distribution.images.domain_name}"
}

output "image_upload_policy_arn" {
  description = "Upload-only policy attached to the API EC2 role."
  value       = aws_iam_policy.image_upload.arn
}

output "api_instance_profile_name" {
  description = "Attach this instance profile to the EC2 instance running the API."
  value       = aws_iam_instance_profile.api.name
}

output "cloudfront_distribution_id" {
  description = "CloudFront distribution serving public profile images."
  value       = aws_cloudfront_distribution.images.id
}
