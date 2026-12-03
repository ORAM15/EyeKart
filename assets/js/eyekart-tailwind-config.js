/* EyeKart — shared Tailwind Play CDN config (F01 design system).
 * Single source of truth for the design tokens. Every page loads this
 * file instead of an inline tailwind.config block. The values are the
 * exact union of the per-page configs that existed before (56 colors +
 * cobalt-diopter, used only by the spatial page) — no value was changed.
 * The same tokens exist as CSS custom properties in
 * assets/css/eyekart-design-system.css for plain-CSS components.
 */

tailwind.config = {
  "darkMode": "class",
  "theme": {
    "extend": {
      "colors": {
        "surface-container": "#e5eeff",
        "primary-fixed-dim": "#c5c6cc",
        "on-secondary-container": "#00647d",
        "background": "#f8f9ff",
        "on-primary": "#ffffff",
        "outline-variant": "#c5c6cb",
        "on-primary-fixed-variant": "#44474c",
        "secondary-fixed": "#b9eaff",
        "surface-subtle": "#EAE8E3",
        "surface-container-low": "#eff4ff",
        "on-error": "#ffffff",
        "on-tertiary-fixed": "#2f1500",
        "surface-container-highest": "#d3e4fe",
        "inverse-surface": "#213145",
        "on-surface-variant": "#45474a",
        "primary-fixed": "#e1e2e8",
        "optical-white": "#FFFFFF",
        "outline": "#75777b",
        "surface-bright": "#f8f9ff",
        "tertiary": "#000000",
        "on-primary-container": "#818489",
        "surface-tint": "#5c5e63",
        "secondary-container": "#8fdfff",
        "secondary-fixed-dim": "#81d1f0",
        "tertiary-fixed-dim": "#ffb77d",
        "on-secondary": "#ffffff",
        "error-container": "#ffdad6",
        "on-tertiary-container": "#c76c00",
        "primary": "#000000",
        "cyan-accent": "#06B6D4",
        "tertiary-container": "#2f1500",
        "on-secondary-fixed-variant": "#004d62",
        "on-background": "#0b1c30",
        "surface-container-high": "#dce9ff",
        "surface": "#f8f9ff",
        "on-tertiary": "#ffffff",
        "surface-container-lowest": "#ffffff",
        "graphite": "#2A2E35",
        "surface-cream": "#F4F3F0",
        "border-hairline": "#E2E8F0",
        "surface-ivory": "#FBFBFA",
        "alert-clinical": "#DC2626",
        "tertiary-fixed": "#ffdcc3",
        "mpesa-green": "#00A859",
        "on-surface": "#0b1c30",
        "on-primary-fixed": "#191c20",
        "on-secondary-fixed": "#001f29",
        "error": "#ba1a1a",
        "on-tertiary-fixed-variant": "#6e3900",
        "inverse-primary": "#c5c6cc",
        "surface-variant": "#d3e4fe",
        "on-error-container": "#93000a",
        "inverse-on-surface": "#eaf1ff",
        "secondary": "#006781",
        "primary-container": "#191c20",
        "surface-dim": "#cbdbf5",
        "cobalt-diopter": "#0047BA"
      },
      "borderRadius": {
        "DEFAULT": "0.125rem",
        "lg": "0.25rem",
        "xl": "0.5rem",
        "full": "0.75rem"
      },
      "spacing": {
        "space-xl": "2.5rem",
        "gutter": "1.5rem",
        "space-md": "1rem",
        "margin-mobile": "1.25rem",
        "margin": "3rem",
        "gutter-mobile": "1rem",
        "space-lg": "1.5rem",
        "space-sm": "0.5rem",
        "space-xs": "0.25rem"
      },
      "fontFamily": {
        "headline-sm": [
          "Plus Jakarta Sans"
        ],
        "headline-lg-mobile": [
          "Playfair Display"
        ],
        "display-lg-mobile": [
          "Playfair Display"
        ],
        "body-lg": [
          "Plus Jakarta Sans"
        ],
        "data-metric": [
          "Plus Jakarta Sans"
        ],
        "headline-md": [
          "Playfair Display"
        ],
        "title-md": [
          "Plus Jakarta Sans"
        ],
        "label-md": [
          "Plus Jakarta Sans"
        ],
        "headline-lg": [
          "Playfair Display"
        ],
        "body-md": [
          "Plus Jakarta Sans"
        ],
        "body-sm": [
          "Plus Jakarta Sans"
        ],
        "label-sm": [
          "Plus Jakarta Sans"
        ],
        "label-lg": [
          "Plus Jakarta Sans"
        ],
        "display-lg": [
          "Playfair Display"
        ]
      },
      "fontSize": {
        "headline-sm": [
          "20px",
          {
            "lineHeight": "28px",
            "fontWeight": "600"
          }
        ],
        "headline-lg-mobile": [
          "26px",
          {
            "lineHeight": "34px",
            "letterSpacing": "-0.01em",
            "fontWeight": "600"
          }
        ],
        "display-lg-mobile": [
          "34px",
          {
            "lineHeight": "42px",
            "letterSpacing": "-0.015em",
            "fontWeight": "600"
          }
        ],
        "body-lg": [
          "16px",
          {
            "lineHeight": "26px",
            "fontWeight": "400"
          }
        ],
        "data-metric": [
          "18px",
          {
            "lineHeight": "24px",
            "letterSpacing": "-0.02em",
            "fontWeight": "700"
          }
        ],
        "headline-md": [
          "24px",
          {
            "lineHeight": "32px",
            "fontWeight": "500"
          }
        ],
        "title-md": [
          "16px",
          {
            "lineHeight": "24px",
            "fontWeight": "600"
          }
        ],
        "label-md": [
          "12px",
          {
            "lineHeight": "16px",
            "letterSpacing": "0.04em",
            "fontWeight": "600"
          }
        ],
        "headline-lg": [
          "32px",
          {
            "lineHeight": "40px",
            "letterSpacing": "-0.01em",
            "fontWeight": "600"
          }
        ],
        "body-md": [
          "14px",
          {
            "lineHeight": "22px",
            "fontWeight": "400"
          }
        ],
        "body-sm": [
          "12px",
          {
            "lineHeight": "18px",
            "fontWeight": "400"
          }
        ],
        "label-sm": [
          "11px",
          {
            "lineHeight": "14px",
            "letterSpacing": "0.06em",
            "fontWeight": "700"
          }
        ],
        "label-lg": [
          "14px",
          {
            "lineHeight": "20px",
            "letterSpacing": "0.02em",
            "fontWeight": "600"
          }
        ],
        "display-lg": [
          "48px",
          {
            "lineHeight": "56px",
            "letterSpacing": "-0.02em",
            "fontWeight": "600"
          }
        ]
      }
    }
  }
};
