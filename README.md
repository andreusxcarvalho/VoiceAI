# Jalan

Jalan is a hands-free voice and camera guide for Singapore.

## Run the demo

Use Node.js 20 or later.

```sh
npm install
cp .env.example .env
npm start
```

Set `OPENAI_API_KEY` in `.env` before running `npm start`. Open `http://localhost:3000` and tap **Start** to allow your microphone and camera. Tap **Look** to ask Jalan about the current view.

Phone browsers need HTTPS for microphone and camera access. Run `npx localtunnel --port 3000` or `cloudflared tunnel --url http://localhost:3000`, then open the HTTPS URL on your phone.

For the clip-on camera, follow the [XIAO ESP32-S3 firmware setup](firmware/xiao_esp32s3/README.md), then select **XIAO camera** in Jalan. The board sends JPEGs to the server over LAN HTTP.
