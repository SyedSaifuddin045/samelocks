# Guide for testers

Thank you for trying SameLocks. It takes about 15 minutes. You need a browser, and no account.

**Open https://samelocks.amplify.app**

SameLocks finds out who can get into an app's data. It also checks that moving an app from Supabase to AWS Amplify lets in nobody new. The check runs on simulated copies in your browser and never touches a real database.

## What to try

Please do the first task before you read anything else here. Say what you expect before each click, and note where you hesitate.

1. **First look.** Open the site. After one minute, write down what you think it does and who it is for.
2. **Check a sample.** Run Crewboard. What did it find? Would you know what to do next?
3. **Look closer.** Open one permission. Then download the zip and read `GUIDE.md` in it. Could you follow it?
4. **Check your own app.** Paste the address of a public GitHub repo that uses Supabase, Amplify or Postgres row rules. Is the answer right?
5. **Try a change.** On the page for trying a change, paste a new migration. Leave out its row rules once, and add them the second time.
6. **Share a result.** Make a link and open it on your phone.

## What to know first

- **Only public repos can be read.** Our server downloads the repo from GitHub. Do not make a private repo public just for this test.
- **A shared link can be opened by anyone who has it.** It holds the names of tables, functions and permissions, and the results. It never holds SQL or code.
- **Reading repos has a daily limit for everyone together**, because the site runs on a free plan. The samples do not count towards it.
- **The live attack on AWS** runs at most once every 10 minutes for everyone.
- **"Not tested" is not a pass**, and a pass is not a security audit.
- Real phones and Safari itself are the least tested. Problems there are especially useful.

## What to send back

Send your notes straight to the person who gave you this guide. If you are happy for anyone to read them, you can [open an issue on GitHub](https://github.com/SyedSaifuddin045/samelocks/issues/new) instead.

- What you did, what you expected and what happened
- The address in the address bar, and a screenshot
- Your browser and device
- For your own repo: its address, if you are happy to share it

Please leave out passwords, keys and customer data.

Three questions at the end:

1. Did you ever think something had passed when it had not?
2. What was the most confusing moment?
3. Would you use this before moving or changing a real app? Why, or why not?
