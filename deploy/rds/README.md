# Amazon RDS certificate bundle

`global-bundle.pem` holds the public root certificates of Amazon RDS for every AWS Region. The backend image copies it to `/opt/eventbook/rds-ca.pem` and connects with `sslmode=verify-full`, so the RDS server certificate and host name are verified.

- **Source:** https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem (linked from the Amazon RDS documentation, "Using SSL/TLS to encrypt a connection to a DB instance").
- **Downloaded:** 2026-12-13.
- **SHA-256:** `90a6f1a7978a1b1b096dca6c57511ca48d3b8cf052f8e704baf358f34ea2f21b`
- **Contents:** 114 certificates, including `Amazon RDS ap-south-1 Root CA RSA2048 G1` (valid until 2061) and `Amazon RDS ap-south-1 Root CA ECC384 G1`.

These are public CA certificates, not secrets. To refresh, download the file again from the source above and update the checksum here.
