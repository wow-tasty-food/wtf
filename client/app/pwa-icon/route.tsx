import { ImageResponse } from "next/og";

// PWA install icons (192/512 PNG) generated at runtime — the repo
// carries no binary icon assets, and the manifest needs real PNGs
// for Chrome's Install app prompt on Android.
export async function GET(request: Request) {
  const sizeParam = new URL(request.url).searchParams.get("size");
  const size = sizeParam === "512" ? 512 : 192;
  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#f04e12",
          color: "#fff6ea",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ fontSize: size * 0.3, fontWeight: 800, lineHeight: 1 }}>
          WTF
        </div>
        <div
          style={{
            fontSize: size * 0.085,
            fontWeight: 600,
            color: "#ffb020",
            marginTop: size * 0.03,
          }}
        >
          Wow Tasty Food
        </div>
      </div>
    ),
    {
      width: size,
      height: size,
      headers: { "Cache-Control": "public, max-age=86400, immutable" },
    }
  );
}
