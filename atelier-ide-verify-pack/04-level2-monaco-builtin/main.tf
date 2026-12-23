# Level 2 Monaco Built-in: HCL / Terraform
terraform {
  required_version = ">= 1.7.0"
}

variable "environment" {
  type    = string
  default = "staging"
}

locals {
  service_name = "atelier-${var.environment}"
}

output "service" {
  value = local.service_name
}
