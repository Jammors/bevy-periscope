# Security

BRP has no authentication. Anything that can reach its port can read and change your running app.

- Only turn on BRP in development builds.
- Set `Access-Control-Allow-Origin` to Periscope's address, never `*`. With `*`, any website you visit can read your app's data.
- That header doesn't stop a website from sending write requests it can't read the answer to. That's one more reason to keep BRP out of release builds.
