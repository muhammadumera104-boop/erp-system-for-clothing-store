# Backup and recovery

A restore from these steps has **not** been tested yet. Test one into a separate project before relying on it. Browser storage is never a backup.

## 1. In-app export (weekly, easy)

Owner → Settings → **Download backup**. This saves the database records as a JSON file. Keep it private (customer and salary data). It does not include product images, receipts or login accounts, and there is no in-app import: use it as a readable safety copy.

## 2. Firestore managed export (restorable)

Needs the Blaze plan and the Google Cloud CLI.

Create a bucket once:
```powershell
gcloud storage buckets create gs://shop-erp-system-backups --location=asia-south1 --project=shop-erp-system
```
Export:
```powershell
gcloud firestore export gs://shop-erp-system-backups/manual-backup --project=shop-erp-system
```
Use a new folder name each time. To automate, create a schedule:
```powershell
gcloud firestore backups schedules create --database="(default)" --recurrence=daily --retention=14d --project=shop-erp-system
```

## 3. Files and logins

```powershell
gcloud storage cp -r gs://shop-erp-system.firebasestorage.app ./storage-backup
```
```powershell
npx firebase auth:export users-backup.json --project shop-erp-system
```
Store these securely and never commit them to Git.

## Restore

1. Stop staff from entering data.
2. Export the current state first, so nothing is lost.
3. Restore into a **new test project** and check it.
4. Only then restore production:
   ```powershell
   gcloud firestore import gs://shop-erp-system-backups/manual-backup --project=shop-erp-system
   ```
   Import overwrites documents with the same ID and keeps newer documents, so for a clean point-in-time recovery restore into an empty database.
5. Verify cash balances, stock counts and a few recent invoices.
