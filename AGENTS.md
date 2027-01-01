# Collaborating on Adaptive

## Keep work in sync

1. Check the current branch, Git remote, working tree and open pull requests before starting. Fetch the shared branch, inspect incoming commits and read relevant discussions. Keep local work intact.
2. Split work into small changes that one person can review. Tell the other contributor which files or interfaces will change before overlapping work. Use a short-lived branch and a pull request for changes that need discussion.
3. Commit a working change after each meaningful step. Include focused tests and any change to the public interface or setup instructions. Stage only the files that belong in the commit. Explain the reason and describe the checks in the handoff.
4. Check for incoming commits again before each push and at intervals during long tasks. Fast-forward a clean branch when safe. If the branch has diverged, inspect both sets of changes before integrating them. Never replace another person's commits or force-push the shared branch.
5. Push validated commits promptly when the owner authorizes publication to that repository. Verify the remote commit after each push. Confirm the active account before any external write. A repository invitation does not authorize deployment, spending or posting on someone else's behalf.

## Protect evidence and people

- Keep API keys, configuration, downloaded studies, participant records, run libraries and private planning files out of Git. Check the staged diff and filenames before committing. Preserve license notices on redistributable material.
- Keep the blind reader independent. Give it the published sources without a known correction, a suggested bug, prior review output or a result from the verifier. Preserve the first proposal, including abstentions and unsupported findings. Label every simulation.
- Only reviewed code may run in the verification path. Treat papers, repository content and model responses as untrusted input. A reviewer approves each test. The CLI determines the numerical result. Document limitations and the source version.
- Publish a scientific finding externally only with explicit approval. A discrepancy warrants a review of the inputs and methods.

## Validate the work

- For discovery changes run `python -m unittest discover -s discovery`.
- For browser changes restore locked dependencies in `ui`, run `node ui/build-web.mjs` and `node --test web/*.test.mjs`. Set `ARE_CLI` to a working executable for real verification tests. Review the page on desktop and mobile.
- In the handoff, state the commit, what changed, what passed, what needs review and whether any live API calls or deployments occurred.
