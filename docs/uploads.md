# Picture uploads (Cloudflare R2)

Owners upload pictures for blocks and products. Until all five `R2_*` settings are present, the upload button is not shown and the image address fields work as before.

## How an upload works

1. The browser sends the file's name, type and size to `POST /api/store/uploads`. The server checks the owner, the type (JPG, PNG, WebP, GIF; not SVG, which can carry scripts), the size (5 MB) and the plan's storage, then returns a link that works for 5 minutes for exactly that type and size.
2. The browser sends the file straight to R2.
3. `POST /api/store/uploads/{id}` asks R2 for the stored size and type before the picture counts as stored.

Files are under `stores/{storeId}/`. An upload counts towards the plan's storage as soon as it is allowed; one never finished is dropped after an hour, at the store's next upload. Without plans in use, the Premium plan's storage is the limit.

Deleting a picture marks its row, deletes the file, then deletes the row. A file R2 failed to delete keeps its row and is tried again at a later upload. Deleting an account deletes its files, and the data download lists their addresses.

## Setup

1. In Cloudflare, create an R2 bucket and turn on its public address (the `r2.dev` address works without a domain, but Cloudflare limits its traffic and means it for testing).
2. Create an API token with **Object Read & Write** on this bucket only.
3. Add this CORS rule to the bucket, with the app's exact address (no trailing slash):

```json
[{ "AllowedOrigins": ["https://YOUR-APP.vercel.app"], "AllowedMethods": ["PUT"], "AllowedHeaders": ["content-type"], "MaxAgeSeconds": 3600 }]
```

4. Set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` and `R2_PUBLIC_URL` in the deployment, then redeploy.
5. Apply the schema change first (the `StoreUpload` table): see [deployment](deployment.md#picture-uploads-rollout).
6. Upload and delete one picture. The browser tests use a local stand-in, so this is the first check against the real service.
