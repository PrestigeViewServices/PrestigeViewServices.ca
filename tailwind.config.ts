import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";
import pvsTokens from "./tokens/pvs-tokens.json";
import { tokenRootRule } from "./lib/pvs-tokens";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    container: {
      center: true,
      padding: {
        DEFAULT: "1rem",
        sm: "1.5rem",
        lg: "2rem",
      },
      screens: {
        "2xl": "1200px",
      },
    },
    extend: {
      colors: {
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        surface: {
          DEFAULT: "hsl(var(--surface))",
          border: "hsl(var(--surface-border))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        ring: "hsl(var(--ring))",
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        lawn: {
          from: "#22C55E",
          to: "#16A34A",
        },
        clearview: {
          from: "#3B82F6",
          to: "#2563EB",
        },
        snowland: {
          from: "#38BDF8",
          to: "#0EA5E9",
        },
        // The new design (ui_v2), straight from tokens/pvs-tokens.json:
        // bg-pvs-navy-950, text-pvs-sun, border-pvs-navy-700, text-pvs-text-muted.
        pvs: pvsTokens.color,
      },
      // ui_v2 sizes. Gaps and padding use the normal Tailwind scale, which is
      // already the 4 px scale in the tokens (gap-4 is 16px).
      spacing: {
        "pvs-touch": pvsTokens.size.touch,
        "pvs-touch-glove": pvsTokens.size.touchGlove,
      },
      transitionDuration: {
        "pvs-feedback": pvsTokens.motion.feedback,
        "pvs-panel": pvsTokens.motion.panel,
      },
      transitionTimingFunction: {
        "pvs-out": pvsTokens.motion.easeOut,
        "pvs-in-out": pvsTokens.motion.easeInOut,
      },
      backgroundImage: {
        "gradient-primary":
          "linear-gradient(hsl(var(--primary-fill)), hsl(var(--primary-fill)))",
        "gradient-lawn": "linear-gradient(#15803D, #15803D)",
        "gradient-clearview":
          "linear-gradient(135deg, #3B82F6 0%, #2563EB 100%)",
        "gradient-snowland": "linear-gradient(#0369A1, #0369A1)",
        // Deep winter: frost white-blue → ice → sky → brand blue. Every stop
        // clears AA for large text on the #090D18 page background (the
        // darkest stop, #3B82F6, is about 5.3:1).
        "gradient-season":
          "linear-gradient(#7DD3FC, #7DD3FC)",
        // Cold glows only: brand blue up top, indigo low-left, ice low-right.
        "hero-radial":
          "radial-gradient(ellipse 80% 60% at 50% 0%, rgba(59,130,246,0.16), transparent 60%), radial-gradient(ellipse 50% 50% at 0% 100%, rgba(99,102,241,0.10), transparent 60%), radial-gradient(ellipse 50% 50% at 100% 100%, rgba(56,189,248,0.10), transparent 60%)",
      },
      borderRadius: {
        "3xl": "16px",
        "2xl": "12px",
        xl: "10px",
        lg: "10px",
        md: "8px",
        sm: "6px",
        // ui_v2 radii (rounded-pvs-md).
        "pvs-sm": pvsTokens.radius.sm,
        "pvs-md": pvsTokens.radius.md,
        "pvs-lg": pvsTokens.radius.lg,
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "var(--font-inter)", "system-ui", "sans-serif"],
        crew: ["var(--font-sora)", "var(--font-inter)", "system-ui", "sans-serif"],
      },
      boxShadow: {
        glow: "0 1px 2px rgba(0,0,0,0.4)",
        "glow-lawn":
          "0 0 0 1px rgba(34,197,94,0.4), 0 8px 32px -8px rgba(34,197,94,0.35)",
        "glow-snow":
          "0 0 0 1px rgba(56,189,248,0.4), 0 8px 32px -8px rgba(56,189,248,0.35)",
        "glow-season":
          "0 0 0 1px rgba(125,211,252,0.35), 0 8px 32px -8px rgba(59,130,246,0.4)",
        card: "0 1px 0 0 rgba(255,255,255,0.04) inset, 0 8px 24px -12px rgba(0,0,0,0.6)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        marquee: {
          "0%": { transform: "translateX(0)" },
          "100%": { transform: "translateX(calc(-50% - 1.5rem))" },
        },
        "marquee-reverse": {
          "0%": { transform: "translateX(calc(-50% - 1.5rem))" },
          "100%": { transform: "translateX(0)" },
        },
        "blob-drift": {
          "0%, 100%": { transform: "translate(0,0) scale(1)" },
          "33%": { transform: "translate(40px,-30px) scale(1.05)" },
          "66%": { transform: "translate(-30px,20px) scale(0.97)" },
        },
        "ambient-float": {
          "0%, 100%": { transform: "translateY(0) rotate(0deg)" },
          "50%": { transform: "translateY(-12px) rotate(-0.6deg)" },
        },
        spotlight: {
          "0%": { opacity: "0", transform: "translate(-72%, -62%) scale(0.5)" },
          "100%": {
            opacity: "1",
            transform: "translate(-50%,-40%) scale(1)",
          },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "fade-up": "fade-up 0.4s ease-out both",
        marquee: "marquee linear infinite",
        "marquee-reverse": "marquee-reverse linear infinite",
        "blob-drift": "blob-drift 18s ease-in-out infinite",
        "ambient-float": "ambient-float 6s ease-in-out infinite",
        spotlight: "spotlight 2s ease .75s 1 forwards",
      },
    },
  },
  plugins: [
    require("tailwindcss-animate"),
    // `embedded:` applies while the dashboard is shown inside the PVS Dispatch
    // app (components/admin/embedded.tsx sets the attribute).
    plugin(({ addVariant }) => addVariant("embedded", "html[data-embedded] &")),
    // ui_v2 design tokens as `--pvs-*` variables on :root, written into the
    // main stylesheet by `@tailwind base`. Variables only: they change nothing
    // until a rule uses them, and those rules live in styles/pvs-v2.css.
    // (Not an @import in globals.css: that makes a second stylesheet, and so a
    // second <link>, on every existing page. See docs/decisions/web-foundation.md.)
    plugin(({ addBase }) => addBase(tokenRootRule(pvsTokens))),
  ],
};

export default config;
