# Wordy for friends (planned address: discount.wordy.info)

A small form. Whoever fills it in gets a store code for the lifetime plan at once, on the page.
Static page + one function (`/api/code`) + a small key-value store. No database, no build step.
It is its own site: `../deploy.sh` (get.wordy.info) does not publish this folder.

## See it on this computer

    node preview.mjs          # http://127.0.0.1:4180, made-up codes, nothing is sent anywhere
    node --test tests/*.test.mjs

Node 22+. `?state=many`, `?state=empty` and `?state=server` show the error states after sending the form; `?lang=en` is English.
The letter that would go to the owner is printed in the terminal at the 6th new code (the preview has no limit per connection, only the daily total).

## Rules (`LIMITS` in `lib/handler.mjs`)

- one code per mailbox; asking again shows the same code (an expired one is replaced)
- 5 new codes a day per connection, 30 a day in total
- more than 5 new codes in 24 hours, or no valid code left: a letter to the owner, at most one in 24 hours

## The live site

Netlify site `wordy-friends`. `./deploy.sh` makes a draft, `./deploy.sh --prod` the live one.
The setting `ALERT_FORM` is the random name of the form that carries the letter to the owner. The address the letter goes to
is set in Netlify (Forms > Submission notifications), never in the code. Without it the page works, only the letter is missing.

## Loading codes

    npm install
    node make-pool.mjs <list from the store> <batch name> <expiry YYYY-MM-DD> pool.json
    NETLIFY_SITE_ID=<site id> netlify blobs:set friends-access pool/ios --input pool.json        # or pool/android

A new batch needs a new batch name. Do not commit the lists; delete them after loading.

## What is stored

| Key | Value |
|---|---|
| `pool/ios`, `pool/android` | batch name, expiry, codes |
| `mail/<hash>` | name, email, how they came, friend, phone, code, time |
| `grant/<time>-<random>` | the same without email and code (for the letter) |
| `taken/…`, `day/…`, `ip/…` | counters; the connection only as a salted hash |
| `alert/last`, `salt` | time of the last letter; random salt |
