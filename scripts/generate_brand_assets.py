import os
import math
from PIL import Image, ImageDraw, ImageFont, ImageFilter

def create_gradient_rect(width, height, radius, start_color, end_color):
    """Creates a supersampled rounded rectangle with a linear gradient."""
    scale = 4  # 4x supersampling for ultra smooth antialiased curves
    w, h = width * scale, height * scale
    r = radius * scale
    
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    
    # Draw linear gradient (top-left to bottom-right)
    for y in range(h):
        for x in range(w):
            factor = (x / w * 0.5) + (y / h * 0.5)
            r_val = int(start_color[0] + factor * (end_color[0] - start_color[0]))
            g_val = int(start_color[1] + factor * (end_color[1] - start_color[1]))
            b_val = int(start_color[2] + factor * (end_color[2] - start_color[2]))
            # Instead of per-pixel, faster scanline with horizontal gradient
            break
            
    # Faster gradient generation
    base = Image.new("RGBA", (w, h))
    base_draw = ImageDraw.Draw(base)
    for i in range(w + h):
        factor = i / (w + h)
        rf = int(start_color[0] + factor * (end_color[0] - start_color[0]))
        gf = int(start_color[1] + factor * (end_color[1] - start_color[1]))
        bf = int(start_color[2] + factor * (end_color[2] - start_color[2]))
        base_draw.line([(i, 0), (0, i)], fill=(rf, gf, bf, 255), width=2)
        
    mask = Image.new("L", (w, h), 0)
    mask_draw = ImageDraw.Draw(mask)
    mask_draw.rounded_rectangle([0, 0, w, h], radius=r, fill=255)
    
    base.putalpha(mask)
    return base, scale

def draw_star(draw, cx, cy, outer_r, inner_r, fill_color):
    """Draws a 4-pointed star with curved concave sides."""
    points = []
    steps = 72
    for i in range(steps):
        angle = 2 * math.pi * i / steps
        # Formula for astroid / 4-pointed star curve
        cos_a = math.cos(angle)
        sin_a = math.sin(angle)
        r = outer_r / (math.pow(abs(cos_a), 0.7) + math.pow(abs(sin_a), 0.7) + 0.001)
        # Clamp to outer_r
        r = min(r, outer_r)
        # Alternate with diamond points
        mod_a = angle % (math.pi / 2)
        if mod_a > math.pi / 4:
            mod_a = math.pi / 2 - mod_a
        interp = mod_a / (math.pi / 4)
        r_actual = inner_r + (outer_r - inner_r) * (1 - math.sin(interp * math.pi / 2) ** 0.5)
        points.append((cx + r_actual * cos_a, cy + r_actual * sin_a))
    draw.polygon(points, fill=fill_color)

def generate_logo_image(size=512):
    scale = 4
    canvas_size = size * scale
    img = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    
    # Rounded badge: margin 8%
    margin = int(canvas_size * 0.08)
    badge_w = canvas_size - 2 * margin
    radius = int(badge_w * 0.24)
    
    start_c = (139, 92, 246)  # #8B5CF6 (Purple)
    end_c = (59, 130, 246)    # #3B82F6 (Blue)
    
    badge = Image.new("RGBA", (badge_w, badge_w))
    b_draw = ImageDraw.Draw(badge)
    for i in range(badge_w * 2):
        factor = i / (badge_w * 2)
        rf = int(start_c[0] + factor * (end_c[0] - start_c[0]))
        gf = int(start_c[1] + factor * (end_c[1] - start_c[1]))
        bf = int(start_c[2] + factor * (end_c[2] - start_c[2]))
        b_draw.line([(i, 0), (0, i)], fill=(rf, gf, bf, 255), width=3)
        
    mask = Image.new("L", (badge_w, badge_w), 0)
    m_draw = ImageDraw.Draw(mask)
    m_draw.rounded_rectangle([0, 0, badge_w, badge_w], radius=radius, fill=255)
    badge.putalpha(mask)
    
    # Soft glow around badge
    glow = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    glow_draw = ImageDraw.Draw(glow)
    glow_draw.rounded_rectangle([margin, margin, margin + badge_w, margin + badge_w], radius=radius, fill=(139, 92, 246, 120))
    glow = glow.filter(ImageFilter.GaussianBlur(int(24 * scale)))
    
    img.paste(glow, (0, 0), glow)
    img.paste(badge, (margin, margin), badge)
    
    # Draw Sparkles on top
    star_layer = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    s_draw = ImageDraw.Draw(star_layer)
    
    cx = canvas_size // 2
    cy = canvas_size // 2
    main_r = int(badge_w * 0.36)
    inner_r = int(main_r * 0.18)
    draw_star(s_draw, cx, cy, main_r, inner_r, (255, 255, 255, 255))
    
    # Top-left sparkle
    tl_cx = int(cx - badge_w * 0.28)
    tl_cy = int(cy - badge_w * 0.28)
    draw_star(s_draw, tl_cx, tl_cy, int(main_r * 0.38), int(inner_r * 0.38), (255, 255, 255, 240))
    
    # Bottom-right sparkle
    br_cx = int(cx + badge_w * 0.29)
    br_cy = int(cy + badge_w * 0.27)
    draw_star(s_draw, br_cx, br_cy, int(main_r * 0.32), int(inner_r * 0.32), (255, 255, 255, 230))
    
    img = Image.alpha_composite(img, star_layer)
    
    # Downsample with Lanczos for perfect anti-aliasing
    final_img = img.resize((size, size), Image.Resampling.LANCZOS)
    return final_img

def generate_svg_favicon():
    svg_content = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="aiGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#8B5CF6"/>
      <stop offset="50%" stop-color="#6366F1"/>
      <stop offset="100%" stop-color="#3B82F6"/>
    </linearGradient>
    <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="8" stdDeviation="16" flood-color="#8B5CF6" flood-opacity="0.45"/>
    </filter>
  </defs>

  <!-- Glowing Rounded Badge -->
  <rect x="32" y="32" width="448" height="448" rx="112" ry="112" fill="url(#aiGrad)" filter="url(#glow)"/>

  <!-- Main Sparkle Star -->
  <path d="M256 104 C256 192 256 192 344 256 C256 320 256 320 256 408 C256 320 256 320 168 256 C256 192 256 192 256 104 Z" fill="#FFFFFF"/>

  <!-- Top-Left Accent Sparkle -->
  <path d="M142 124 C142 148 142 148 166 164 C142 180 142 180 142 204 C142 180 142 180 118 164 C142 148 142 148 142 124 Z" fill="#FFFFFF" opacity="0.95"/>

  <!-- Bottom-Right Accent Sparkle -->
  <path d="M374 316 C374 336 374 336 394 350 C374 364 374 364 374 384 C374 364 374 364 354 350 C374 336 374 336 374 316 Z" fill="#FFFFFF" opacity="0.9"/>
</svg>"""
    return svg_content

def generate_og_image(logo_img):
    """Generates a high-impact 1200x630 OpenGraph social share card."""
    w, h = 1200, 630
    img = Image.new("RGBA", (w, h), (11, 15, 25, 255)) # Dark navy background
    draw = ImageDraw.Draw(img)
    
    # Ambient glows
    glow1 = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    g1_draw = ImageDraw.Draw(glow1)
    g1_draw.ellipse([50, -100, 550, 400], fill=(139, 92, 246, 50))
    glow1 = glow1.filter(ImageFilter.GaussianBlur(80))
    
    glow2 = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    g2_draw = ImageDraw.Draw(glow2)
    g2_draw.ellipse([700, 200, 1300, 800], fill=(59, 130, 246, 45))
    glow2 = glow2.filter(ImageFilter.GaussianBlur(90))
    
    img = Image.alpha_composite(img, glow1)
    img = Image.alpha_composite(img, glow2)
    draw = ImageDraw.Draw(img)
    
    # Decorative subtle grid lines
    grid_color = (255, 255, 255, 8)
    for x in range(0, w, 48):
        draw.line([(x, 0), (x, h)], fill=grid_color)
    for y in range(0, h, 48):
        draw.line([(0, y), (w, y)], fill=grid_color)
        
    # Fonts
    font_bold_title = ImageFont.truetype("C:/Windows/Fonts/segoeuib.ttf", 64)
    font_sub = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 26)
    font_pill = ImageFont.truetype("C:/Windows/Fonts/segoeuib.ttf", 18)
    font_badge = ImageFont.truetype("C:/Windows/Fonts/segoeuib.ttf", 16)
    font_url = ImageFont.truetype("C:/Windows/Fonts/segoeuib.ttf", 20)

    # Place Logo (160x160)
    logo_resized = logo_img.resize((150, 150), Image.Resampling.LANCZOS)
    img.paste(logo_resized, (80, 90), logo_resized)
    
    # Category Tag / Badge
    tag_bg = (16, 185, 129, 35) # Emerald transparent
    tag_border = (16, 185, 129, 180)
    draw.rounded_rectangle([260, 90, 680, 126], radius=18, fill=tag_bg, outline=tag_border, width=1)
    # Live dot
    draw.ellipse([275, 103, 285, 113], fill=(52, 211, 153, 255))
    draw.text((298, 97), "AUTONOMOUS DARK STORE PLATFORM", fill=(52, 211, 153), font=font_badge)
    
    # Title: DarkStore AI
    draw.text((260, 138), "DarkStore AI", fill=(255, 255, 255), font=font_bold_title)
    
    # Subtitle
    draw.text((260, 218), "Intelligent Store Management & Predictive Fulfillment", fill=(203, 213, 225), font=font_sub)
    draw.text((260, 256), "Zero missed orders. Zero wastage. Powered by real-time predictive AI.", fill=(148, 163, 184), font=font_sub)
    
    # Feature Pill Cards across the bottom
    cards = [
        ("⚡ Real-Time Omnichannel Sync", "Blinkit · Zepto · Instamart · Flipkart"),
        ("🧠 AI Demand Forecasting", "98.3% Backtested Daily Confidence"),
        ("📦 Autonomous Replenishment", "Smart PO Thresholds & Stock Safety")
    ]
    
    card_w = 328
    card_h = 135
    card_y = 350
    
    for idx, (head, desc) in enumerate(cards):
        cx = 80 + idx * (card_w + 28)
        # Card background
        draw.rounded_rectangle([cx, card_y, cx + card_w, card_y + card_h], radius=16, fill=(19, 26, 42, 230), outline=(51, 65, 85, 200), width=1)
        # Highlight top border
        draw.line([(cx + 20, card_y), (cx + card_w - 20, card_y)], fill=(139, 92, 246, 180), width=2)
        # Text
        draw.text((cx + 18, card_y + 24), head, fill=(241, 245, 249), font=font_pill)
        draw.text((cx + 18, card_y + 68), desc, fill=(148, 163, 184), font=ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 16))
        
    # Bottom footer line
    draw.line([(80, 520), (w - 80, 520)], fill=(30, 41, 59, 255), width=1)
    
    # Live URL badge on bottom right
    draw.ellipse([82, 555, 92, 565], fill=(52, 211, 153))
    draw.text((102, 548), "darkstore-ai.vercel.app", fill=(226, 232, 240), font=font_url)
    draw.text((w - 380, 548), "Enterprise Quick Commerce Engine", fill=(100, 116, 139), font=font_url)
    
    return img

def main():
    public_dir = os.path.join(os.getcwd(), "public")
    os.makedirs(public_dir, exist_ok=True)
    
    print("Generating DarkStore AI branding assets...")
    
    # 1. SVG Favicon
    svg_data = generate_svg_favicon()
    with open(os.path.join(public_dir, "favicon.svg"), "w", encoding="utf-8") as f:
        f.write(svg_data)
    print("✓ Created public/favicon.svg")
    
    # 2. Master Logo
    logo = generate_logo_image(512)
    logo.save(os.path.join(public_dir, "logo512.png"), format="PNG")
    print("✓ Created public/logo512.png")
    
    # 3. Apple Touch Icon (180x180)
    apple_icon = logo.resize((180, 180), Image.Resampling.LANCZOS)
    apple_icon.save(os.path.join(public_dir, "apple-touch-icon.png"), format="PNG")
    print("✓ Created public/apple-touch-icon.png")
    
    # 4. Standard PNG Favicons
    fav_32 = logo.resize((32, 32), Image.Resampling.LANCZOS)
    fav_32.save(os.path.join(public_dir, "favicon-32x32.png"), format="PNG")
    
    fav_16 = logo.resize((16, 16), Image.Resampling.LANCZOS)
    fav_16.save(os.path.join(public_dir, "favicon-16x16.png"), format="PNG")
    print("✓ Created public/favicon-32x32.png and favicon-16x16.png")
    
    # 5. Multi-size ICO File
    ico_sizes = [(16, 16), (32, 32), (48, 48), (64, 64)]
    logo.save(
        os.path.join(public_dir, "favicon.ico"),
        format="ICO",
        sizes=ico_sizes
    )
    print("✓ Created public/favicon.ico with multi-resolution icon frames")
    
    # 6. OpenGraph Social Share Card (1200x630)
    og = generate_og_image(logo)
    og.convert("RGB").save(os.path.join(public_dir, "og-image.png"), format="PNG", quality=95)
    print("✓ Created public/og-image.png")
    
    print("All branding assets generated successfully!")

if __name__ == "__main__":
    main()
