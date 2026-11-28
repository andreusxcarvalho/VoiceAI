declare namespace Cloudflare {
  interface Env {
    OPENAI_API_KEY?: string;
    OPENAI_REALTIME_MODEL?: string;
    OPENAI_TEXT_MODEL?: string;
    OPENAI_DETAILED_MODEL?: string;
    OPENAI_MAX_MODEL?: string;
    ELEVENLABS_API_KEY?: string;
    ELEVENLABS_VOICE_ID?: string;
    ELEVENLABS_MODEL?: string;
    DB?: D1Database;
    BUCKET?: R2Bucket;
  }
}
