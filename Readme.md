This repository uses a monorepo structure containing both the Frontend and Backend services. We follow a feature-branching workflow to ensure code quality and automated deployments.
## Getting Started: Branching Strategy
The ``develop`` branch is the default branch and serves as the source of truth for all ongoing development.

Workflow Steps:
* Switch to Develop: Always start by ensuring your local ```develop``` branch is up to date.

```Bash
git checkout develop
git pull origin develop
```
* Create a Feature Branch: Create a new branch for your specific task.
```Bash
git checkout -b feature/your-feature-name
```
* Make Changes: Implement your frontend or backend updates.
* Raise a Pull Request (PR): Once your changes are pushed to GitHub, open a PR targeting the develop branch.

## CI/CD Pipeline: Smart Deployments
We use Path-Based Filtering in our GitHub Actions to optimize our CI/CD process. The pipeline intelligently detects which parts of the application have changed to avoid unnecessary builds.

| Change Detected In | Triggered Action                                                     |
| ------------------ | -------------------------------------------------------------------- |
| frontend/ folder   | Triggers the Frontend Deployment pipeline github​.                   |
| Backend/ folder    | Triggers the Backend Deployment pipeline github​.                    |
| Both folders       | Triggers both Frontend and Backend pipelines simultaneously github​. |

### How it works:
The workflow uses the ```dorny/paths-filter`` action to analyze the files changed between your feature branch and the ```develop``` branch.
* Frontend trigger: frontend/**
* Backend trigger: Backend/**🛠 

### Prerequisites
* Git installed locally.
* Access to the repository secrets for deployment (AWS, ECR, etc.).

## Best Practices
* Keep PRs focused on a single feature or fix.
* Ensure all linting and tests pass locally before pushing.
* Provide a clear description in your PR of what was changed and why.