variable "aws_region" {
  description = "AWS region for the DocNet image bucket."
  type        = string
  default     = "ap-south-1"
}

variable "bucket_name" {
  description = "Globally unique S3 bucket name for DocNet images."
  type        = string
}
