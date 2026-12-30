# Atlas Community en français

[Accueil](../README.md) · [Installation Cloudflare](deploy.md) · [Accès des agents](agents.md)

Atlas regroupe les pages, les tâches et les bases de données. Chaque installation dispose de son propre stockage. Tu peux autoriser un agent à lire une base pendant sept jours sans lui donner accès aux autres pages.

## Essayer sur son ordinateur

Installe Node.js 24 LTS. Ouvre un terminal à la racine du dossier extrait, au même niveau que `package.json`.

```sh
npm ci
npm run dev
```

1. Ouvre [Atlas en local](http://127.0.0.1:8787).
2. Sélectionne le fichier `.atlas/local/activation.txt` ou colle son contenu. Sur Mac, utilise **Commande + Maj + .** pour afficher le dossier caché.
3. Crée un mot de passe unique d’au moins douze caractères. Conserve-le dans un gestionnaire. Aucun e-mail de réinitialisation n’est prévu.
4. Depuis le menu du compte, ouvre **Settings**, puis choisis **Français**.
5. Crée une base de test, ajoute une fiche et utilise **Agents et applications** pour tester un accès en lecture seule.

Arrête le serveur avec Ctrl+C. La même commande `npm run dev` le redémarre avec tes données. Ne supprime pas le dossier `.atlas`.

## Installer sur son propre compte Cloudflare

Lance `npm run check`. Connecte-toi à Cloudflare avec `npx wrangler login` puis vérifie le compte avec `npx wrangler whoami`. Choisis un nouveau nom de Worker et crée une base D1 vide dédiée.

```sh
npx wrangler d1 create mon-atlas-data
```

Remplace les valeurs d’exemple, notamment l’UUID de la base et le sous-domaine Workers de ton compte. Vérifie que le Worker ciblé n’existe pas déjà.

```sh
npm run configure -- --name mon-atlas --database mon-atlas-data --database-id UUID_DE_LA_BASE --origin https://mon-atlas.mon-sous-domaine.workers.dev
npm run plan
```

Sauvegarde `.atlas/production/` dans un emplacement privé et chiffré. Après vérification du compte, du nom et de la base, la commande suivante publie le Worker.

```sh
npm run deploy -- --confirm mon-atlas
```

Ouvre l’adresse HTTPS et utilise cette fois `.atlas/production/activation.txt`. Cette installation a ses propres identifiants. Le contenu local reste sur ton ordinateur.

## À retenir

- Un seul propriétaire par installation. Les invitations et liens publics sont désactivés.
- Les clés Gemini et Unsplash sont facultatives. Les services externes peuvent recevoir les données nécessaires aux fonctions utilisées.
- Ne publie jamais `.atlas/`, tes exports de base, tes jetons ou le code d’activation.
- Avant une mise à jour, sauvegarde D1 et la configuration. Suis la [procédure de restauration](deploy.md).
