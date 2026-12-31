# Schéma d un bloc

Le schéma machine-readable complet est dans [`block.schema.json`](./block.schema.json). Le format versionne `schemaVersion: 1`.

## Exemple minimal

```json
{
  "schemaVersion": 1,
  "id": "demo-comp",
  "name": "Démo compétition",
  "style": "comp",
  "mode": "free",
  "wall": { "width": 4, "height": 5, "overhang": 0.25, "frictionCoeff": 0.82 },
  "holds": [
    {
      "id": "start-left-hand",
      "label": "Départ main gauche",
      "type": "bac",
      "position": { "x": -0.65, "y": 1.35, "z": 0.08 },
      "rotation": { "x": 0, "y": 0, "z": 0 },
      "scale": { "x": 1, "y": 0.8, "z": 0.7 },
      "depthMm": 45,
      "gripQuality": 0.9,
      "directionVector": { "x": 0, "y": -1, "z": 0.15 },
      "frictionCoeff": 0.9,
      "restFactor": 0.75,
      "chalkWear": 0,
      "tags": ["start", "hand"]
    }
  ],
  "volumes": [],
  "start": {
    "hands": ["start-left-hand", "start-right-hand"],
    "feet": ["start-left-foot", "start-right-foot"]
  },
  "top": { "hands": ["top-left", "top-right"] }
}
```

## Principes

- `gripQuality`, `restFactor` et `chalkWear` sont bornés entre 0 et 1.
- `directionVector` indique la traction optimale ; il est normalisé à l usage.
- `type` couvre bac, reglette, arquée, bidoigt, inversée, plat, volume et compression.
- `style` couvre `comp`, `psycho` et `spray` ; le style `spray` active la palette multicolore du Spraywall.
- `mode` couvre `free`, `competition` et `circuit` ; les blocs du circuit utilisent des identifiants et des chronos propres à chaque étape.
- `start.hands` et `start.feet` doivent chacun contenir deux prises valides.
- `top.hands` désigne les prises qui valident la sortie.
- Les volumes utilisent le même transform TRS et peuvent représenter dièdres, arêtes, dévers ou macros.
- Les matrices ne sont pas dupliquées dans le JSON : elles sont dérivées de `position`, `rotation` et `scale`, ce qui évite les désynchronisations à l édition.
