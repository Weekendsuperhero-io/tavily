# Demo pitch (City Hall Decoded)

Try it: **https://agentmaestro.app**

Block Decoder shows what's happening on any San Francisco block right now. Type an address and we show building permits and the last two weeks of 311 requests, kept in sync from DataSF into Cloudflare D1 by a cron that runs every minute, while Tavily searches in real time for street closures, events, incidents, hearings and the city's own pages. Claude reads all of it and writes a plain-language briefing with citations, and every item lands on one map with layers you can switch on and off: happening now, permits, 311 and the offices to visit. Ask a follow-up like "I want to open a cafe here" and you get the permits, the office and the hearing that matter for that block.

## 60-second demo script
1. Click "Mission & 16th now". Read the headline and the Happening now card.
2. Toggle layers in the bar at the top right (it's also the legend): red is happening now, yellow is the key permits, purple is 311.
3. Click a Happening now item: the map flies to it and opens it. Click its Source link (or hover a [n] citation) to show it's a live page Tavily found.
4. Click "Open a coffee shop" to show the same map answering a business question with steps and citations.
