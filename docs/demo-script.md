# Sidekick | AI Voice Hackathon

## Two-minute live demo

Use the phone camera. Mirror the phone so judges can see the camera view, live transcript and scrapbook.

**0:00–0:15 | Hook**

**Presenter** “Imagine standing at a hawker stall in Chinatown. You want to order, but you can’t read the menu board. This is Sidekick, a hands-free personal assistant that can read it to you.”

**0:15–0:35 | Landmark and interruption**

*Hold up a printed photo of Sri Mariamman Temple’s entrance tower.*

**Ask Sidekick** “What am I looking at? Tell me a bit about its history.”

*Let Sidekick name the temple. Interrupt while it’s still speaking.*

**Ask Sidekick** “Wait, what’s the name of the tower? Just the name.”

**0:35–0:53 | Read the menu**

*Swap in a printed hawker menu with a clear chicken rice listing and price.*

**Ask Sidekick** “Read the chicken rice listing and its price aloud in Mandarin.”

**0:53–1:12 | Weather-aware next stop**

**Ask Sidekick** “Check the next two hours of weather in Chinatown. Where should we go next? Give me one stop.”

*Let Sidekick give a recommendation based on the live forecast.*

**1:12–1:30 | Save a scrapbook card**

*Hold the menu up again.*

**Ask Sidekick** “Save this moment. Caption it ‘Our first chicken rice in Chinatown.’”

*Show the new scrapbook card with the menu photo and caption.*

**1:30–1:40 | Buffer and transition**

*Use these seconds if a reply runs long. Leave the scrapbook card visible, then switch to the ChatGPT Site QR.*

**1:40–2:00 | Impact and QR**

**Presenter** “For older and low-vision travellers, reading a sign or ordering lunch can mean asking someone for help. Sidekick can read signs and menus aloud in English, Mandarin, Malay or Tamil. Scan the QR code to visit Sidekick’s ChatGPT Site.”

## Submission blurb

**One-line pitch**

Sidekick is a hands-free personal assistant that sees through a camera, reads signs and menus aloud, and saves the trip as you go.

**Three-sentence description**

Point a phone or clip-on camera at a landmark, sign or hawker menu and ask Sidekick about it out loud. You can interrupt as it speaks, and it checks the live NEA forecast when you ask where to go next. Say “save this moment” to add the photo and a caption to your trip scrapbook.

**Tech used**

- OpenAI Realtime (`gpt-realtime-2.1-mini`) over WebRTC for voice, camera images and tool calls.
- Phone camera or clip-on XIAO ESP32-S3 for images.
- Live NEA two-hour weather forecast from data.gov.sg and a tool that saves photos and captions.
- ChatGPT Site for the project page.

**Why it matters for Singapore**

Older and low-vision travellers can hear what a hawker stall serves and how much it costs. Sidekick reads signs and menus aloud in English, Mandarin, Malay or Tamil, so travellers can explore and order with more independence.

## Pre-demo checklist

- [ ] Connect the demo devices to the phone hotspot and test the Realtime session and weather lookup.
- [ ] Pair earbuds to prevent echo. Check that judges can follow Sidekick’s replies on the mirrored transcript.
- [ ] Pack the printed Sri Mariamman Temple photo and the hawker menu. Check that the chicken rice listing and price are legible on camera.
- [ ] Load the OpenAI API key and confirm the demo session connects.
- [ ] Grant microphone and camera permissions in the demo browser before going on stage.
- [ ] Keep a backup screen recording with audio ready to play locally.
- [ ] Put the ChatGPT Site QR on the closing slide and scan it from a second phone.
- [ ] Submit by 9:00 p.m. Singapore time.
