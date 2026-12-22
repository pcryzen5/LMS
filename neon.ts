import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  // Declare your Neon services here
  preview: {
    realtime: {
      allowedOrigins: [
        "http://localhost:5173",
        "https://learnsphere-lms-z1wc.netlify.app",
      ],
    },
  },
  auth: false,
  aiGateway: true,
  functions: {
    platform: {
      name: "LearnSphere Platform Function",
      source: "./neon-functions/platform.ts",
      env: {
        NEON_FUNCTION_SHARED_SECRET: {
          value: process.env.NEON_FUNCTION_SHARED_SECRET,
          required: false,
        },
      },
    },
  },
  // Branch policy: per-branch tuning
  branch: (branch) => {
    if (branch.isDefault) {
      // Default branch: no overrides, uses project defaults
      return {};
    }
    if (!branch.exists) {
      // New non-default branches: auto-expire
      // Run `neon checkout <name>` to create a new branch with these settings
      return { ttl: "7d" };
    }
    // Existing branch: no changes
    return {};
  },
});
