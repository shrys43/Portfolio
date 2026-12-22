# Portfolio

## Contact form backend

The contact form needs this Node.js server running to save messages to SQLite and send them through Gmail. A static host such as GitHub Pages cannot run the backend; deploy `server.js` to a Node.js host or run it locally.

1. Install Node.js 22.5 or later, then run `npm install`.
2. Copy `.env.example` to `.env`. Set `GMAIL_USER` to the Gmail account that will send mail and set `GMAIL_APP_PASSWORD` to an app password created for that account. Do not use the normal Gmail password. `CONTACT_TO_EMAIL` is the inbox that receives messages.
3. Run `npm start`, then open `http://localhost:3000`. Check `http://localhost:3000/api/health`; `emailConfigured` should be `true`.
4. On the deployed Node host, configure the same environment variables. Set `DATABASE_PATH` to a file on persistent storage provided by the host; otherwise SQLite messages may be lost when the service restarts or redeploys.
5. If the portfolio frontend is hosted on a different domain, add its exact origin (scheme and hostname, no path or trailing slash) to `CORS_ORIGINS`, and set `window.CONTACT_API_URL` in the contact-form script in `index.html` to the deployed backend URL ending in `/api/contact`. For example:

   ```js
   var API_URL = window.CONTACT_API_URL || "/api/contact";
   ```

   Replace the fallback with the deployed URL, such as `https://your-backend.example/api/contact`, or define `window.CONTACT_API_URL` before the main script. Same-origin deployments can keep the default.

The backend exposes `GET /api/health` and `POST /api/contact`. Submitted messages are stored even when Gmail is not configured or delivery fails; the API returns an error rather than reporting a failed email as sent.