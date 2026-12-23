# Evidence 02: first Amplify deployment

- **Date:** 2026-12-23 18:29 IST
- **Purpose:** prove the platform before writing the app. This is a throwaway test page, not the submission.
- **Skill guidance followed:** create the app, then deploy prebuilt output to `preview`, never straight to production

```console
$ aws amplifygen3 create --name samelocks-test --region us-east-1 --yes
$ aws amplifygen3 deploy --prebuilt ./dist --env preview --region us-east-1
Deploying to App "samelocks-test"
→ Uploading files
✓ Files uploaded in 1.3s

DeploymentID q7k0thcg4e created in Environment preview!
  Visit:    URL Pending
  Monitor:  https://us-east-1.console.aws.amazon.com/amplifygen3/apps/samelocks-test/deployments/preview/q7k0thcg4e
The deployment URL will be shown once the deployment completes.
  → Queued...
  → In progress...
  ✓ Built in 0.4s
  ✓ Deployed in 1.3s
  ✓ Deployment succeeded! (3.9s)

DeploymentID q7k0thcg4e created in Environment preview!
  Visit:    https://preview-qmm7--samelocks-test.amplify.app
  Monitor:  https://us-east-1.console.aws.amazon.com/amplifygen3/apps/samelocks-test/deployments/preview/q7k0thcg4e
A new URL can take up to a minute to reach every edge location, so the first visitors may see intermittent errors. No action is needed.
✓ https://preview-qmm7--samelocks-test.amplify.app answers 200 after 1s
```
