import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

const config = {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      screens: {
        shell: "900px"
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        display: ["Manrope", "Inter", "system-ui", "sans-serif"]
      },
      fontSize: {
        support: ["13px", "20px"]
      },
      letterSpacing: {
        title: "-0.01em"
      },
      spacing: {
        row: "13px"
      },
      borderRadius: {
        card: "var(--radius-card)",
        badge: "var(--radius-badge)",
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)"
      },
      colors: {
        brand: {
          primary: "rgb(var(--brand-primary) / <alpha-value>)",
          primaryHover: "rgb(var(--brand-primary-hover) / <alpha-value>)",
          navy: "rgb(var(--brand-navy) / <alpha-value>)",
          background: "rgb(var(--brand-background) / <alpha-value>)",
          surface: "rgb(var(--brand-surface) / <alpha-value>)",
          success: "hsl(var(--success-fg))",
          // Old pages put dark text on this fill, so it stays bright until each page uses the warning pair.
          warning: "#F9A825",
          danger: "hsl(var(--danger-fg))",
          border: "rgb(var(--brand-border) / <alpha-value>)"
        },
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))"
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))"
        },
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))"
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))"
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))"
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
          hover: "hsl(var(--accent-hover))",
          soft: "hsl(var(--accent-soft))",
          row: "hsl(var(--accent-row))",
          chart: "hsl(var(--accent-chart))"
        },
        "ink-2": "hsl(var(--ink-2))",
        hairline: "hsl(var(--hairline))",
        success: { fg: "hsl(var(--success-fg))", bg: "hsl(var(--success-bg))" },
        warning: { fg: "hsl(var(--warning-fg))", bg: "hsl(var(--warning-bg))" },
        danger: { fg: "hsl(var(--danger-fg))", bg: "hsl(var(--danger-bg))" },
        neutral: { fg: "hsl(var(--neutral-fg))", bg: "hsl(var(--neutral-bg))" },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))"
        },
        border: { DEFAULT: "hsl(var(--border))", strong: "hsl(var(--input))" },
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        chart: {
          "1": "hsl(var(--chart-1))",
          "2": "hsl(var(--chart-2))",
          "3": "hsl(var(--chart-3))",
          "4": "hsl(var(--chart-4))",
          "5": "hsl(var(--chart-5))"
        }
      }
    }
  },
  plugins: [tailwindcssAnimate]
} satisfies Config;

export default config;
