# SubAutomatic

Zero-key, edge-cached Stremio subtitle add-on that automatically aligns out-of-sync movie and episode subtitles and displays a live match accuracy score (`96% · +11.4s`).

## Deploy to Cloudflare Workers

1. Upload `wrangler.jsonc`, `package.json`, and `worker.js` to your GitHub repository.
2. Connect the repository in **Cloudflare Dashboard → Workers & Pages → Create**, or run:
   ```bash
   npx wrangler deploy
