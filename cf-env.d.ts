declare global {
  namespace NodeJS {
    interface ProcessEnv extends CloudflareEnv {
        TAVILY_API_KEY: string;
        SUPERMEMORY_API_KEY: string;
        GOOGLE_GENERATIVE_AI_API_KEY: string;
        BACKEND_SECURITY_KEY: string;
        GOOGLE_CLIENT_ID: string;
        GOOGLE_CLIENT_SECRET: string;
    }
  }
}
export {};
