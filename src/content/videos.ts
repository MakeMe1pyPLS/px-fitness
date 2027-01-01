// Demo videos shown in the app, keyed by exercise id or fight lesson id.
// Paste a link from YouTube (incl. Shorts, unlisted is fine), TikTok, an
// Instagram Reel, Vimeo, or an .mp4 file. Example:
//   'push-up': 'https://www.youtube.com/shorts/XXXXXXXXXXX',
//   'jab': 'https://www.tiktok.com/@pxfitnessltd/video/1234567890123456789',
// For fight lessons, an .mp4 unlocks the full Technique player (slow-mo, loop,
// mirror, captions per step). Add the second each step starts at to sync captions:
//   'jab': { url: '/demos/jab.mp4', steps: [0, 1.5, 3.2] },
// Exercise ids live in src/lib/exercises.ts, lesson ids in src/lib/fightLessons.ts.
// Only add videos PX owns or has permission to use.

export type VideoEntry = string | { url: string; steps?: number[] };
export const VIDEOS: Record<string, VideoEntry> = {
};
