ANTIGRAVITY SKILL PACK — LEARNING PLATFORM

This pack contains six workspace-specific Antigravity Agent Skills tailored to the React + Vite, Node.js + Express, PostgreSQL/Prisma, multi-tenant SaaS, and Cloudflare Stream LMS project.

INSTALLATION
1. Close the ZIP after downloading it and extract its contents into the root of your learning-platform project folder.
2. Ensure the folders are placed as:
   learning-platform/
     AGENTS.md
     .agents/
       skills/
         react-vite-frontend/SKILL.md
         express-api-security/SKILL.md
         postgres-prisma-data-modeling/SKILL.md
         saas-multitenancy-rbac/SKILL.md
         cloudflare-stream-video/SKILL.md
         testing-and-verification/SKILL.md
3. Merge the included .agents folder into your existing .agents folder if Windows asks. Do not replace your existing AGENTS.md.
4. In Antigravity, reopen or refresh the workspace if necessary. Start a new conversation and ask: "List the workspace skills you discovered and summarize when you will use each. Do not modify files."
5. If skills do not appear, verify each SKILL.md begins with YAML frontmatter containing a unique `name` and a clear `description`, then consult current Antigravity documentation for discovery behavior.

NOTES
- These are project-scoped instructions, not plugins and not executable code.
- Skills help the agent follow conventions but cannot guarantee zero errors or hallucinations.
- Keep AGENTS.md as the primary project-wide rules file; use these focused skills for domain-specific procedures.
- Do not commit credentials or secrets to the repository.

Official docs: https://www.antigravity.google/docs/skills?tab=ide
