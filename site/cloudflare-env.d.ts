declare namespace Cloudflare {
  interface Env {
    OPENAI_API_KEY?: string;
    OPENAI_REALTIME_MODEL?: string;
    DB?: D1Database;
    BUCKET?: R2Bucket;
  }
}
