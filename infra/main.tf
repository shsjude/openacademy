terraform {
  required_version = ">= 1.6.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
}
provider "aws" {
  region              = "us-east-1"
  profile             = "silverlens"
  allowed_account_ids = ["460047018384"]
  default_tags {
    tags = { Project = "SkoolHarbor", Environment = "demo", ManagedBy = "Terraform" }
  }
}
variable "hosted_zone_id" { type = string }
variable "budget_email" { type = string }
variable "monthly_budget" { default = "60" }
variable "enable_ec2_backend" { default = false }
variable "enable_migration_access" { default = false }
variable "google_sso_enabled" { default = false }
# No existing application infrastructure is imported or referenced.
data "aws_availability_zones" "available" { state = "available" }
resource "aws_vpc" "demo" {
  cidr_block           = "10.73.0.0/16"
  enable_dns_hostnames = true
  enable_dns_support   = true
  tags                 = { Name = "skoolharbor-demo" }
}
resource "aws_internet_gateway" "demo" { vpc_id = aws_vpc.demo.id }
resource "aws_subnet" "public" {
  vpc_id            = aws_vpc.demo.id
  cidr_block        = "10.73.0.0/24"
  availability_zone = data.aws_availability_zones.available.names[0]
  tags              = { Name = "skoolharbor-api-public" }
}
resource "aws_subnet" "db" {
  count             = 2
  vpc_id            = aws_vpc.demo.id
  cidr_block        = "10.73.${count.index + 10}.0/24"
  availability_zone = data.aws_availability_zones.available.names[count.index]
  tags              = { Name = "skoolharbor-db-private-${count.index}" }
}
resource "aws_route_table" "public" { vpc_id = aws_vpc.demo.id }
resource "aws_route" "internet" {
  route_table_id         = aws_route_table.public.id
  destination_cidr_block = "0.0.0.0/0"
  gateway_id             = aws_internet_gateway.demo.id
}
resource "aws_route_table_association" "public" {
  subnet_id      = aws_subnet.public.id
  route_table_id = aws_route_table.public.id
}
resource "aws_security_group" "api" {
  name   = "skoolharbor-api"
  vpc_id = aws_vpc.demo.id
  ingress {
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  ingress {
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
resource "aws_security_group" "db" {
  name   = "skoolharbor-postgres"
  vpc_id = aws_vpc.demo.id
  ingress {
    from_port       = 5432
    to_port         = 5432
    protocol        = "tcp"
    security_groups = [aws_security_group.api.id]
  }
}
resource "aws_db_subnet_group" "demo" {
  name       = "skoolharbor-demo"
  subnet_ids = aws_subnet.db[*].id
}
resource "aws_db_instance" "demo" {
  identifier                      = "skoolharbor-demo"
  engine                          = "postgres"
  engine_version                  = "16"
  instance_class                  = "db.t4g.micro"
  allocated_storage               = 20
  max_allocated_storage           = 0
  storage_type                    = "gp3"
  storage_encrypted               = true
  db_name                         = "skoolharbor"
  username                        = "skoolharbor_owner"
  manage_master_user_password     = true
  db_subnet_group_name            = aws_db_subnet_group.demo.name
  vpc_security_group_ids          = [aws_security_group.db.id]
  publicly_accessible             = false
  multi_az                        = false
  backup_retention_period         = 7
  deletion_protection             = true
  skip_final_snapshot             = false
  final_snapshot_identifier       = "skoolharbor-demo-final"
  auto_minor_version_upgrade      = true
  enabled_cloudwatch_logs_exports = ["postgresql"]
}
resource "aws_s3_bucket" "demo" { bucket = "skoolharbor-demo-460047018384-us-east-1" }
resource "aws_s3_bucket_public_access_block" "demo" {
  bucket                  = aws_s3_bucket.demo.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}
resource "aws_s3_bucket_server_side_encryption_configuration" "demo" {
  bucket = aws_s3_bucket.demo.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}
resource "aws_s3_bucket_versioning" "demo" {
  bucket = aws_s3_bucket.demo.id
  versioning_configuration { status = "Enabled" }
}
resource "aws_s3_bucket_lifecycle_configuration" "demo" {
  bucket = aws_s3_bucket.demo.id
  rule {
    id     = "expire-old-versions"
    status = "Enabled"
    filter { prefix = "" }
    noncurrent_version_expiration { noncurrent_days = 30 }
    abort_incomplete_multipart_upload { days_after_initiation = 7 }
  }
}
resource "aws_s3_bucket_cors_configuration" "demo" {
  bucket = aws_s3_bucket.demo.id
  cors_rule {
    allowed_headers = ["*"]
    allowed_methods = ["GET", "PUT", "HEAD"]
    allowed_origins = ["https://skoolharbor.com", "https://www.skoolharbor.com"]
    expose_headers  = ["ETag"]
    max_age_seconds = 3600
  }
}
resource "aws_cognito_user_pool" "demo" {
  name                = "skoolharbor-demo"
  username_attributes = ["email"]
  username_configuration { case_sensitive = false }
  admin_create_user_config { allow_admin_create_user_only = true }
  password_policy {
    minimum_length                   = 16
    require_lowercase                = true
    require_uppercase                = true
    require_numbers                  = true
    require_symbols                  = true
    temporary_password_validity_days = 1
  }
  account_recovery_setting {
    recovery_mechanism {
      name     = "admin_only"
      priority = 1
    }
  }
  deletion_protection = "ACTIVE"
}
resource "aws_cognito_user_pool_client" "demo" {
  name                                 = "skoolharbor-react"
  user_pool_id                         = aws_cognito_user_pool.demo.id
  generate_secret                      = false
  explicit_auth_flows                  = ["ALLOW_USER_SRP_AUTH", "ALLOW_REFRESH_TOKEN_AUTH", "ALLOW_ADMIN_USER_PASSWORD_AUTH"]
  allowed_oauth_flows_user_pool_client = true
  allowed_oauth_flows                  = ["code"]
  allowed_oauth_scopes                 = ["openid", "email", "profile", "phone"]
  supported_identity_providers         = var.google_sso_enabled ? ["COGNITO", "Google"] : ["COGNITO"]
  callback_urls                        = ["https://skoolharbor.com/callback", "https://www.skoolharbor.com/callback"]
  logout_urls                          = ["https://skoolharbor.com/login", "https://www.skoolharbor.com/login"]
  prevent_user_existence_errors        = "ENABLED"
  enable_token_revocation              = true
  access_token_validity                = 1
  id_token_validity                    = 1
  refresh_token_validity               = 1
}
resource "aws_cognito_user_pool_domain" "demo" {
  domain       = "skoolharbor-demo-460047018384"
  user_pool_id = aws_cognito_user_pool.demo.id
}
resource "aws_cognito_user_group" "roles" {
  for_each     = toset(["SUPERADMIN", "SCHOOLADMIN", "TEACHER", "STUDENT", "GUARDIAN"])
  name         = each.value
  user_pool_id = aws_cognito_user_pool.demo.id
}
resource "aws_amplify_app" "demo" {
  name     = "skoolharbor-demo"
  platform = "WEB"
  custom_rule {
    source = "https://www.skoolharbor.com"
    target = "https://skoolharbor.com"
    status = "301"
  }
  custom_rule {
    source = "</^[^.]+$|\\.(?!(css|gif|ico|jpg|jpeg|js|png|svg|txt|woff|woff2|ttf|map|json|pdf|webp)$)([^.]+$)/>"
    target = "/index.html"
    status = "200"
  }
}
resource "aws_amplify_branch" "demo" {
  app_id      = aws_amplify_app.demo.id
  branch_name = "demo"
  stage       = "PRODUCTION"
}
resource "aws_cloudwatch_log_group" "api" {
  name              = "/skoolharbor/demo/api"
  retention_in_days = 7
}
resource "aws_budgets_budget" "demo" {
  name         = "skoolharbor-demo-monthly"
  budget_type  = "COST"
  limit_amount = var.monthly_budget
  limit_unit   = "USD"
  time_unit    = "MONTHLY"
  cost_filter {
    name   = "TagKeyValue"
    values = ["user:Project$SkoolHarbor"]
  }
  dynamic "notification" {
    for_each = [50, 80, 100]
    content {
      comparison_operator        = "GREATER_THAN"
      threshold                  = notification.value
      threshold_type             = "PERCENTAGE"
      notification_type          = "ACTUAL"
      subscriber_email_addresses = [var.budget_email]
    }
  }
  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "FORECASTED"
    subscriber_email_addresses = [var.budget_email]
  }
}
# Approved economical EC2 backend.
data "aws_ssm_parameter" "ubuntu" {
  name = "/aws/service/canonical/ubuntu/server/24.04/stable/current/amd64/hvm/ebs-gp3/ami-id"
}
resource "aws_iam_role" "api" {
  name               = "skoolharbor-demo-api"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Principal = { Service = "ec2.amazonaws.com" }, Action = "sts:AssumeRole" }] })
}
resource "aws_iam_role_policy_attachment" "ssm" {
  role       = aws_iam_role.api.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}
resource "aws_iam_role_policy" "api" {
  role = aws_iam_role.api.id
  policy = jsonencode({ Version = "2012-10-17", Statement = concat([
    { Effect = "Allow", Action = ["ssm:GetParameter", "ssm:GetParameters"], Resource = "arn:aws:ssm:us-east-1:460047018384:parameter/skoolharbor/demo/*" },
    { Effect = "Allow", Action = ["s3:ListBucket"], Resource = aws_s3_bucket.demo.arn },
    { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], Resource = "${aws_s3_bucket.demo.arn}/*" },
    { Effect = "Allow", Action = ["cognito-idp:AdminCreateUser", "cognito-idp:AdminGetUser", "cognito-idp:AdminUpdateUserAttributes", "cognito-idp:AdminEnableUser", "cognito-idp:AdminDisableUser", "cognito-idp:ListUsers", "cognito-idp:AdminAddUserToGroup", "cognito-idp:AdminDeleteUser"], Resource = aws_cognito_user_pool.demo.arn },
    { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.api.arn}:*" }
  ], var.enable_migration_access ? [{ Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = aws_db_instance.demo.master_user_secret[0].secret_arn }] : []) })
}
resource "aws_iam_instance_profile" "api" {
  name = "skoolharbor-demo-api"
  role = aws_iam_role.api.name
}
resource "aws_instance" "api" {
  count                       = var.enable_ec2_backend ? 1 : 0
  ami                         = data.aws_ssm_parameter.ubuntu.value
  instance_type               = "t3.small"
  subnet_id                   = aws_subnet.public.id
  vpc_security_group_ids      = [aws_security_group.api.id]
  iam_instance_profile        = aws_iam_instance_profile.api.name
  associate_public_ip_address = true
  metadata_options { http_tokens = "required" }
  root_block_device {
    volume_size = 20
    volume_type = "gp3"
    encrypted   = true
  }
  credit_specification { cpu_credits = "standard" }
  user_data = file("${path.module}/bootstrap-ec2.sh")
  tags      = { Name = "skoolharbor-demo-api" }
}
resource "aws_eip" "api" {
  count    = var.enable_ec2_backend ? 1 : 0
  instance = aws_instance.api[0].id
  domain   = "vpc"
}
resource "aws_route53_record" "api" {
  count           = var.enable_ec2_backend ? 1 : 0
  zone_id         = var.hosted_zone_id
  name            = "api.skoolharbor.com"
  type            = "A"
  ttl             = 300
  records         = [aws_eip.api[0].public_ip]
  allow_overwrite = false
}
output "database_endpoint" { value = aws_db_instance.demo.address }
output "database_master_secret_arn" { value = aws_db_instance.demo.master_user_secret[0].secret_arn }
output "bucket" { value = aws_s3_bucket.demo.id }
output "cognito_pool_id" { value = aws_cognito_user_pool.demo.id }
output "cognito_client_id" { value = aws_cognito_user_pool_client.demo.id }
output "amplify_app_id" { value = aws_amplify_app.demo.id }

resource "aws_s3_bucket_policy" "tls_only" {
  bucket = aws_s3_bucket.demo.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{
    Sid       = "RequireTLS", Effect = "Deny", Principal = "*", Action = "s3:*",
    Resource  = [aws_s3_bucket.demo.arn, "${aws_s3_bucket.demo.arn}/*"],
    Condition = { Bool = { "aws:SecureTransport" = "false" } }
  }] })
}

output "instance_id" { value = try(aws_instance.api[0].id, null) }
output "api_public_ip" { value = try(aws_eip.api[0].public_ip, null) }
resource "aws_cloudwatch_metric_alarm" "ec2_credits" {
  count               = var.enable_ec2_backend ? 1 : 0
  alarm_name          = "skoolharbor-ec2-low-cpu-credits"
  namespace           = "AWS/EC2"
  metric_name         = "CPUCreditBalance"
  dimensions          = { InstanceId = aws_instance.api[0].id }
  comparison_operator = "LessThanThreshold"
  threshold           = 10
  evaluation_periods  = 3
  period              = 300
  statistic           = "Average"
  treat_missing_data  = "notBreaching"
}
resource "aws_cloudwatch_metric_alarm" "db_storage" {
  alarm_name          = "skoolharbor-rds-storage-low"
  namespace           = "AWS/RDS"
  metric_name         = "FreeStorageSpace"
  dimensions          = { DBInstanceIdentifier = aws_db_instance.demo.identifier }
  comparison_operator = "LessThanThreshold"
  threshold           = 5368709120
  evaluation_periods  = 3
  period              = 300
  statistic           = "Average"
}
resource "aws_cloudwatch_metric_alarm" "db_surplus" {
  alarm_name          = "skoolharbor-rds-surplus-credit-charges"
  namespace           = "AWS/RDS"
  metric_name         = "CPUSurplusCreditsCharged"
  dimensions          = { DBInstanceIdentifier = aws_db_instance.demo.identifier }
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  evaluation_periods  = 1
  period              = 300
  statistic           = "Sum"
  treat_missing_data  = "notBreaching"
}
resource "aws_cloudwatch_metric_alarm" "log_volume" {
  alarm_name          = "skoolharbor-api-log-volume"
  namespace           = "AWS/Logs"
  metric_name         = "IncomingBytes"
  dimensions          = { LogGroupName = aws_cloudwatch_log_group.api.name }
  comparison_operator = "GreaterThanThreshold"
  threshold           = 26214400
  evaluation_periods  = 1
  period              = 86400
  statistic           = "Sum"
  treat_missing_data  = "notBreaching"
}
resource "aws_cloudwatch_log_group" "rds" {
  name              = "/aws/rds/instance/skoolharbor-demo/postgresql"
  retention_in_days = 7
}
resource "aws_amplify_domain_association" "demo" {
  app_id                = aws_amplify_app.demo.id
  domain_name           = "skoolharbor.com"
  wait_for_verification = false
  sub_domain {
    branch_name = aws_amplify_branch.demo.branch_name
    prefix      = ""
  }
  sub_domain {
    branch_name = aws_amplify_branch.demo.branch_name
    prefix      = "www"
  }
}
