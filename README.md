<div align="center">

# 🥃 Génépi Ops

**L'appli de survie d'une bande de skieurs.**
*Parce que « t'es où ? » au télésiège, ça va deux minutes.*

[![Dernière version](https://img.shields.io/github/v/release/Kianouch/Genepi-Ops?label=APK&color=7cb342&logo=android&logoColor=white)](../../releases/latest)
[![Build](https://img.shields.io/github/actions/workflow/status/Kianouch/Genepi-Ops/android.yml?label=build&logo=githubactions&logoColor=white)](../../actions)
![Android](https://img.shields.io/badge/Android-natif-3DDC84?logo=android&logoColor=white)
![iPhone](https://img.shields.io/badge/iPhone-web%20app-000?logo=apple&logoColor=white)
![Wear OS](https://img.shields.io/badge/Montre-Wear%20OS%20alpha-4285F4?logo=wearos&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-0%25-red)
![Génépi](https://img.shields.io/badge/G%C3%A9n%C3%A9pi-obligatoire-c0ca33)

🗺️ Radar des potes · 💶 Comptes au centime · 🥃 Tournées photographiées à trois · ☀️ Bulletin neige à 8 h · 🆘 SOS hors-piste

</div>

> **En une phrase** : on retrouve les potes sur le domaine sans s'appeler toutes les dix minutes, on sait qui doit combien au bar, on immortalise chaque tournée de Génépi en triptyque, et si quelqu'un ne bouge plus depuis 20 minutes, tout le monde est prévenu (chute… ou pause bar).

### ✨ Le meilleur

- 🥃 **Tournée !** : un bouton, un compte à rebours synchronisé sur tous les téléphones, *clic*, trois photos prises à la même seconde et collées en triptyque avec le numéro de la tournée et le nom de celui qui raque.
- 👑 **Badges** : Mécène, Pique-assiette, Foie d'acier. La honte est publique et mise à jour en temps réel.
- 📡 **Radar** : la bande sur la carte des pistes, des RDV notifiés, et une alerte quand l'un de vous fait la sieste dans la poudreuse.
- 💶 **Comptes** : au prorata des jours de présence, avec des jauges qui virent au rouge quand le budget bar explose (et il explose).
- ⭐ **Moment épique** : un tap pendant le saut de l'année, et le soir on sait où chercher dans les rushes GoPro.
- ✈️ **Hors ligne** : pas de réseau au sommet ? Tout part dès que ça capte.

- **Android** : vraie appli (Capacitor), APK compilé et signé par GitHub Actions, publié dans les [Releases](../../releases).
- **iPhone** : la même interface en web app, installée depuis Safari sur l'écran d'accueil.
- **Montre** : appli Wear OS (Galaxy Watch) en alpha, dans `wear/` : tournée, messages rapides, boussole vers les potes, le jour, SOS.
- **Serveur** : Node.js en natif (sans Docker), derrière Apache ou nginx et Cloudflare.

> Dépôt public : aucune clé, aucun code d'accès, aucun prénom ni donnée perso ici. Tout ça vit dans `server/config.json`, sur le serveur uniquement.

---

## Sommaire

1. [Fonctions](#fonctions)
2. [Installer l'appli](#installer-lappli)
3. [Architecture](#architecture)
4. [Installer le serveur](#installer-le-serveur)
5. [Configuration du serveur](#configuration-du-serveur)
6. [Synchro Tricount (API non officielle)](#synchro-tricount-api-non-officielle)
7. [Compiler et publier l'APK](#compiler-et-publier-lapk)
8. [Développement local](#développement-local)
9. [Logs et débogage](#logs-et-débogage)
10. [Vie privée et sécurité](#vie-privée-et-sécurité)
11. [Arborescence](#arborescence)
12. [Changelog](#changelog)

---

## Fonctions

| Onglet | Ce qu'il fait |
|---|---|
| 🗺️ **Radar** | **Classement du jour** (km, dénivelé, altitude max, temps de ski, estimés depuis les points du radar, ou depuis une **trace importée** de Strava, Garmin, Google Maps… : voir « Importer une trace »). Position de chacun sur la carte (OpenTopoMap + pistes OpenSnowMap) avec l'heure de la dernière mise à jour et la distance. Bouton **RDV** (lieu + heure, notifié aux autres). Bouton **⭐ Moment épique**. Partage coupé automatiquement hors heures de ski et à l'appart, ou à la main. |
| 💶 **Comptes** | Ajout d'une dépense en quelques taps (montant, catégorie, qui paie, pour qui). Partage au prorata des jours de présence. Jauges bouffe (30 €/jour/pers.) et bar + Génépi (60 €/jour/pers.), du jour et du séjour. Soldes et « qui doit quoi ». Loyer partagé au prorata des nuits de chacun (dates d'arrivée et de départ demandées à la saisie). Export CSV. |
| 🥃 **Génépi** | Compteur de tournées (qui a payé, combien, shots bus), qui est en retard, badges **Mécène**, **Pique-assiette**, **Foie d'acier**, et des **achievements secrets** (animation + notif au déblocage). Types de tournée : 🥃 Génépi, 🍺 Fart, 🍻 Bière (bar détecté par GPS). Bouton **Tournée !** : compte à rebours synchronisé sur tous les téléphones, photo automatique au même instant, **triptyque** avec numéro, date, heure et payeur, à partager. |
| ☀️ **Météo** (bulletin) | Météo sommet (~2 700 m) et village (1 550 m) : température, ciel, vent, hauteur de neige, neige fraîche, isotherme 0 °C, prévisions à 3 jours (Open-Meteo). Risque d'avalanche du jour noté par la bande, lien vers le bulletin officiel, webcam, pistes ouvertes. Notification à 8 h, qui ouvre l'onglet Webcam. |
| 🚡 **Pistes** | **Compte à rebours avant la dernière montée de la télécabine** tout en haut, en **vert** (plus d'1 h, large), **orange** (20 min à 1 h, rapproche-toi) ou **rouge** (moins de 20 min, fonce), à la seconde près sous l'heure ; puis fermeture des remontées et dernière descente. Horaires officiels de la station (19/12 au 06/02 : 9 h – 16 h 15, dernière montée 16 h, dernière descente 16 h 30 ; 07/02 au 09/04 : 9 h – 16 h 45, 16 h 30, 17 h). Ensuite l'état de chaque remontée et piste (ouvert, fermé, prévu, horaires), lu par le serveur sur le bulletin Lumiplan de Valfréjus toutes les 10 min (7 h à 19 h), et un lien vers le plan des pistes en direct. |
| 📷 **Webcam** | Webcam Skaping de **Punta Bagna** (2 737 m) : dernière photo en grand (le panorama défile du doigt, plein écran au toucher), curseur pour revoir les photos du jour et de la veille, autres caméras de Valfréjus (Plateau d'Arrondaz, Petit Vallon, départ télécabine), lien vers le direct Skaping. Le serveur récupère les photos toutes les 10 min de 6 h à 21 h. La notif météo de 8 h ouvre cet onglet. |
| ⋯ **Plus** | **SOS** et numéros d'urgence, moments épiques (pour retrouver les rushes GoPro). **Réglages** dans une page à part (apparence, partage de position, notifications, mises à jour, logs, serveur, compte) et **Admin** (écran admin, calage du plan, bars). |
| 💬 **Tchat** (bulle en haut, à côté de SOS) | Fil de la bande, à part de WhatsApp : **messages rapides en un appui** (« 🚡 Au télésiège », « ⬇️ On se retrouve en bas », « 🍺 Pause bière », « 🏃 J'arrive », « 🚽 Aller-retour appart, partez sans moi »…) et texte libre. Notif chez les autres, pastille des non-lus. Les messages rapides de la montre y arrivent aussi. 200 derniers messages gardés. |

**Importer une trace** (Radar › Classement du jour › 📥) : chacun peut envoyer le fichier d'une journée enregistrée par une autre appli. Le serveur en tire les mêmes stats que le radar, jour par jour, et elles remplacent celles du radar pour cette personne quand elles en disent plus (plus de km). Formats lus : **GPX** (Strava, Slopes, Komoot, OsmAnd…), **TCX** et **FIT** (Garmin, Coros, Suunto, Polar, Wahoo), **KML** (traces horodatées), **Timeline Google Maps** (export du téléphone `Timeline.json`, export iPhone, ou ancien Takeout `Records.json`), compressés en `.gz` ou non. Seuls les jours du séjour sont gardés (une Timeline couvre des années), et seulement le ski sur le domaine. Les points sont ramenés à un toutes les 15 s, le rythme du radar, pour que les stats restent comparables. Pas de connexion directe à Strava : depuis fin 2024, son [contrat d'API](https://support.strava.com/hc/en-us/articles/31798729397773-API-Agreement-Update-How-Data-Appears-on-3rd-Party-Apps) interdit de montrer les données d'un utilisateur à d'autres, ce qui est le principe même du classement. API : `POST /api/import?name=<fichier>` (corps = le fichier), `DELETE /api/import?date=AAAA-MM-JJ`.

**Mode voiture** (Plus › Voiture) : écran plein cadre à gros chiffres, pour un boîtier Android branché à l'écran de la voiture ou un téléphone sur support. Trois infos : la **route restante** et l'heure d'arrivée, la **conso moyenne** du trajet, la **part roulée en électrique** (moteur thermique arrêté). En dessous : vitesse, km, litres, batterie et réservoir quand la voiture les donne. L'écran reste allumé, et l'appli relancée en route revient directement dessus.
- **Route** : la position GPS est projetée sur l'axe A6 / A43 de Paris à Valfréjus (ou retour), avec des km approchés. Ni réseau ni service externe, mais pas de bouchons ni de déviations : garder Waze ou Maps pour la navigation. La position ne quitte pas l'appareil.
- **OBD** (Android) : adaptateur ELM327 en Bluetooth classique ou BLE. L'associer dans les réglages d'Android, puis le choisir dans les réglages du mode voiture. Un adaptateur n'accepte souvent qu'une appli à la fois.
- **Lecture seule** : le code natif refuse toute commande hors d'une courte liste de lectures (modes 01 et 09, sans le numéro de série du véhicule). Rien n'est écrit, aucun défaut n'est effacé.
- **Conso** : débit d'essence si la voiture le donne (PID 9D ou 5E), sinon estimée depuis l'air aspiré (PID 10, ou 0B et 0F avec un 1,6 L), et affichée « estimée ».
- **Batterie** : valeur brute du calculateur, qui peut différer de celle du tableau de bord.
- **Démo** : des chiffres faux pour voir l'écran sans la voiture. **Relever tout ce que dit la voiture** : note dans les logs les réponses brutes, pour savoir ce qu'un modèle donne vraiment.

**Apparence** : thème **jour / nuit** qui suit le réglage d'Android ou de l'iPhone, ou choisi à la main (Plus › Apparence, ou l'icône palette en haut), et mode **plein soleil** (contraste maximal, gros boutons pour les gants). Palette « station de ski » : bleu glacier, neige, ardoise, couleurs de pistes pour les états.

Toujours visible : bouton **SOS** en haut, bandeaux rouges/jaunes pour un SOS ou une **alerte d'immobilité** (quelqu'un qui ne bouge plus depuis 20 min sur le domaine pendant les heures de ski).

**Hors ligne** : tout ce qui est saisi sans réseau est gardé sur le téléphone et envoyé au retour du réseau.

### Android et iPhone

| Fonction | Android | iPhone (web app) |
|---|---|---|
| Installation | APK, mises à jour proposées au démarrage | Safari > Partager > Sur l'écran d'accueil |
| Position sur le radar | En continu, appli ouverte ou en arrière-plan (pas si on la glisse hors des applis récentes) | Seulement appli ouverte |
| Notifications | Natives (RDV, SOS, alerte, messages, tournées, 8 h), même appli fermée ou téléphone redémarré | Push web, si l'appli est sur l'écran d'accueil |
| Photo de tournée | Oui | Oui, appli ouverte et caméra autorisée |

### ⌚ Montre (Wear OS, alpha)

Appli autonome pour Galaxy Watch (Wear OS 3 et plus) : elle parle directement au serveur (Wi-Fi, LTE, ou internet du téléphone en Bluetooth). Les notifications (RDV, SOS, tournées, messages) arrivent déjà sur la montre par le téléphone, comme toutes les notifs Android.

| Écran | Ce qu'il fait |
|---|---|
| 🥃 **Tournée !** | Génépi, Fart ou Bière en deux taps. C'est toi qui paies, pour tous les présents du jour. Les téléphones lancent le compte à rebours et la photo comme d'habitude ; la montre fait son propre compte à rebours en vibrant, puis **SANTÉ !** |
| 💬 **Messages rapides** | « 🚡 Au télésiège », « 🥃 Pause génépi », « ⬇️ On se retrouve en bas », « ⏳ Attendez-moi ! »… envoyés à la bande (notif sur leurs téléphones), et les derniers reçus. |
| 🧭 **Potes** | Une **flèche de boussole** par pote, avec la distance, l'écart d'altitude (↑ / ↓) et l'âge de sa position. Position de la montre par son GPS, ou celle du téléphone en attendant. |
| ☀️ **Le jour** | Compte à rebours avant la **dernière montée de la télécabine** (vert / orange / rouge), remontées ouvertes, météo en haut et en bas, neige fraîche, isotherme, risque d'avalanche, RDV. |
| 🆘 **SOS** | Appui long : SOS à toute la bande avec la position. Un SOS ou une alerte d'immobilité d'un pote s'affiche en bandeau ; on le touche et la boussole pointe vers lui, avec un bouton « Vu, j'arrive ». |
| **Tuile** | Glisser depuis le cadran : Tournée, Messages, Potes, et le prochain RDV. |
| **Mises à jour** | Bouton ⬆️ sur l'accueil quand une nouvelle version de la montre est publiée : téléchargement et installation depuis la montre. |
| **Raccourci « Tournée ! »** | Une deuxième icône qui ouvre directement la tournée, à mettre sur le **bouton Action** de la Galaxy Watch Ultra. |

Hors réseau, les envois (tournée, message, SOS) attendent sur la montre et partent dès que ça capte.

**Batterie** : rien ne tourne quand l'appli est fermée ou l'écran éteint. Appli ouverte : GPS seulement sur l'écran Potes (un point toutes les 10 s, précision équilibrée, coupé tout seul au bout de 3 min avec un bouton pour le relancer), boussole à ~5 mesures/s, serveur interrogé toutes les 60 s sur l'accueil et 30 s sur Potes et Le jour, jamais sur les autres écrans. Le SOS utilise la dernière position connue, sans allumer le GPS.

---

## Installer l'appli

**Android**

1. Télécharger le dernier `genepi-ops-x.y.z.apk` dans les [Releases](../../releases).
2. L'ouvrir et autoriser l'installation depuis le navigateur (la première fois).
3. Choisir son nom, entrer son **code perso**.
4. Autoriser la position (**« Lorsque l'appli est utilisée »** suffit, Android ne propose pas mieux), les **notifications**, puis l'**activité en arrière-plan** quand l'appli le demande (sinon Samsung finit par l'endormir). Vérifier avec Plus › Réglages › **Notifications** : une notif d'essai arrive 15 s plus tard, appli fermée.

Les mises à jour : l'appli interroge les Releases GitHub à chaque démarrage et propose la nouvelle version. On l'installe par-dessus, les données restent.

**iPhone (appli native, via Sideloadly)**

1. Télécharger le `genepi-ops-x.y.z.ipa` dans les [Releases](../../releases) (construit par GitHub Actions sur macOS, non signé).
2. Sur un ordi (Windows ou Mac) : [Sideloadly](https://sideloadly.io), brancher l'iPhone, glisser l'IPA, se connecter avec un **identifiant Apple gratuit**.
3. Sur l'iPhone : Réglages > Général > VPN et gestion de l'appareil > faire confiance au profil, puis activer le **mode développeur** si iOS le demande.
4. Limites d'un compte Apple gratuit : l'appli **expire au bout de 7 jours** (réinstaller l'IPA remet le compteur à zéro, les données restent) et **pas de notifications push** du serveur (les notifs locales marchent).

**iPhone : les deux ensemble (recommandé)**

L'appli native (Sideloadly) envoie la position en arrière-plan ; la web app ajoutée à l'écran d'accueil reçoit les **push** du serveur. Elles se répartissent le travail toutes seules : la web app ne fait pas de GPS quand l'appli native du même compte est active, et l'appli native se tait (pas de notifs locales) quand la web app iPhone est abonnée aux push. Aucune notif en double. La web app guide l'ajout à l'écran d'accueil et l'activation des notifs.

**iPhone (web app seule, en secours)**

1. Ouvrir l'adresse du serveur dans **Safari**.
2. Partager > **Sur l'écran d'accueil**.
3. Ouvrir l'appli depuis l'écran d'accueil, se connecter, puis Plus > **Activer les notifications**.

**Montre Galaxy Watch (Wear OS)**

Pas de Play Store : on installe l'APK en ADB sans fil, depuis un ordi sur le même Wi-Fi que la montre.

1. Télécharger `genepi-ops-montre-x.y.apk` dans la préversion **montre-v…** des [Releases](../../releases).
2. Sur la montre : Paramètres > À propos de la montre > Logiciel > toucher **Version du logiciel** 5 fois (options de développement activées).
3. Paramètres > Options de développement : activer **Débogage ADB** et **Débogage sans fil**, puis **Associer un nouvel appareil** : la montre affiche une adresse `IP:port` et un code.
4. Sur l'ordi, avec les [platform-tools Android](https://developer.android.com/tools/releases/platform-tools) :
   ```bash
   adb pair IP:PORT_D_ASSOCIATION        # entrer le code affiché
   adb connect IP:PORT_DU_DEBOGAGE       # le port affiché sur l'écran « Débogage sans fil »
   adb install -r genepi-ops-montre-0.1.apk
   ```
5. Ouvrir **Génépi Ops** sur la montre, choisir son nom, entrer son **code perso** (le même que sur le téléphone ; le clavier de la montre ou la saisie sur le téléphone). Autoriser la position quand la boussole la demande.
6. Bouton Action (Ultra) : dans les paramètres de la montre, section des boutons (Fonctions avancées), choisir l'appli **Tournée !**.

**Mises à jour** (depuis la montre 0.2) : l'appli regarde les préversions `montre-v…` des Releases GitHub au lancement (au plus toutes les 3 h). Si une version plus récente existe, un bouton **⬆️ Montre x.y dispo** apparaît sur l'accueil : elle télécharge l'APK et l'installe elle-même. La première fois, la montre demande d'autoriser Génépi Ops à installer des applis, puis de confirmer ; ensuite, Android peut la mettre à jour sans rien demander. On peut aussi chercher à la main en touchant la ligne de version en bas de l'accueil. Seule la 0.1 (qui n'a pas ce bouton) se remplace avec `adb install -r`.

Même identifiant et même clé de signature que l'appli téléphone.

---

## Architecture

```
 Android (Capacitor)  ─┐
                       ├─ HTTPS + WebSocket ─ Cloudflare ─ Apache/nginx ─ Node (127.0.0.1:8787)
 iPhone (web app)     ─┤
 Montre (Wear OS)     ─┘                                                     │
                                                                             ├─ MariaDB (ou data/state.json), data/photos/
                                                                             ├─ Open-Meteo (bulletin)
                                                                             └─ GitHub Issues (logs)
```

- **Interface** : JavaScript sans framework, construit par Vite. Le même code sert l'APK et la web app.
- **État partagé** : chaque modification est une *op* (`expense.add`, `tournee.start`, `rdv.add`…) avec un identifiant unique. Le même réducteur (`shared/reducer.js`) tourne sur le téléphone et sur le serveur : on applique tout de suite en local, on met en file d'attente, on envoie. Rejouer une op ne fait rien, donc la file hors ligne est sans risque.
- **Temps réel** : WebSocket pour les ops, les positions et le bulletin. Horloge alignée sur le serveur (mesure au plus petit aller-retour) pour que le compte à rebours des tournées tombe au même moment partout.
- **Arrière-plan Android** : plugin `background-geolocation` (service de premier plan) et HTTP natif pour l'envoi des positions, qui continue quand l'écran est éteint. 
- **Notifications Android** : un second service de premier plan (`BandeService`, natif, sans Firebase ni GPS) garde une requête `GET /api/notifs` ouverte ; le serveur y répond dès qu'il a une notif pour ce téléphone, sinon au bout de 90 s. Il survit à la fermeture de l'appli, repart après un redémarrage ou une mise à jour, et rattrape les notifs manquées (12 h au plus). Une alarme le contrôle toutes les 15 min environ.
- **Positions** : au plus une toutes les 2 minutes (un peu plus vite si on a bougé de plus de 150 m), gardées 48 h.
- **Alerte d'immobilité** : vérifiée chaque minute par le serveur (20 min dans un rayon de 40 m, sur le domaine, hors appart, pendant les heures de ski).
- **Stockage** : **MariaDB** (recommandé) ou, sans base configurée, un fichier JSON écrit de façon atomique. Les photos et le plan restent en fichiers. Voir [Base de données](#base-de-données-mariadb).

---

## Installer le serveur

Sur une Debian/Ubuntu avec un accès root :

```bash
curl -fsSL https://raw.githubusercontent.com/Kianouch/Genepi-Ops/main/deploy/install.sh -o genepi.sh
bash genepi.sh
```

Le script `deploy/install.sh` (relançable sans risque) :

1. installe git, curl et Node.js 22 si besoin ;
2. crée l'utilisateur système `genepi` et clone le dépôt dans `/opt/genepi-ops` ;
3. installe les dépendances et construit la web app ;
4. garde `server/config.json` s'il existe ; sinon il le copie depuis `CONFIG_SRC=/chemin/config.json` ou en génère un neuf ;
5. installe et démarre le service systemd `genepi-ops` ;
6. **reverse proxy** : détecte qui tient les ports 80/443.
   - **Apache** : ajoute seulement le vhost `genepi.conf`, n'active que les modules manquants (proxy, proxy_http, proxy_wstunnel, headers, ssl), lance `apache2ctl configtest` avant et après, et revient en arrière si le test échoue. Les autres sites ne sont pas touchés.
   - **nginx** : ajoute un fichier dans `sites-available`.
   - **rien** : installe nginx.
7. demande un certificat **Let's Encrypt** avec certbot, pour ce domaine seulement (compatible Cloudflare SSL « Full (strict) ») ;
8. installe la commande **`genepi-update`** et teste l'URL publique.

Variables possibles : `DOMAIN`, `BRANCH`, `DIR`, `PORT`, `CONFIG_SRC`.

**Mise à jour** : `genepi-update`. **Retour arrière** : `genepi-rollback` (version précédente), `genepi-rollback v0.1.23` (version précise), `genepi-rollback --list`. Les données et la config ne bougent pas ; `genepi-update` repasse sur la dernière version. **Logs** : `journalctl -u genepi-ops -f`.

### Mise à jour automatique (webhook GitHub)

À chaque nouvelle version publiée (release `v1.9`, `v2.0`… créée par la CI une fois l'APK construit), GitHub prévient le serveur, qui se met à jour tout seul. Les simples commits sans nouvelle version ne déclenchent rien.

1. Le serveur reçoit `POST /api/hooks/github`, vérifie la **signature HMAC-SHA256** avec `webhookSecret` (config), et ne garde que l'événement « release publiée » (le `ping` de GitHub répond aussi). Signature fausse : refus, noté dans le journal Admin.
2. Il ne lance rien lui-même (il tourne en `genepi`, pas en root) : il dépose une demande dans `/var/lib/genepi-ops/trigger/update`.
3. L'unité systemd `genepi-autoupdate.path` (root) voit la demande et lance `genepi-autoupdate` : `genepi-update`, puis vérifie que le serveur répond. **Si la mise à jour échoue ou si le serveur ne repart pas, retour automatique au commit d'avant** (`genepi-rollback`), puis nouvelle vérification. Une seule mise à jour à la fois.

**Mise en place, une fois** : `genepi-update` (installe les unités et crée le secret), puis `genepi-webhook-info` affiche ce qu'il faut coller dans GitHub > Settings > Webhooks > Add webhook (URL, `application/json`, secret, événement « Releases » seulement). GitHub envoie un `ping` : coche verte = c'est branché.

**Suivre** : `journalctl -u genepi-autoupdate -n 50` ou `/var/log/genepi-autoupdate.log`. **Couper** : `systemctl disable --now genepi-autoupdate.path` (ou désactiver le webhook dans GitHub). Les changements de config restent manuels.

### Base de données (MariaDB)

Sur une machine où MariaDB tourne déjà : `genepi-db-setup` (après un `genepi-update`). Le script `deploy/mariadb-setup.sh` :

1. se connecte en root (socket, ou demande le mot de passe root de MariaDB) ;
2. crée la base `genepi_ops` et l'utilisateur `'genepi_ops'@'localhost'` avec un mot de passe aléatoire et des droits **sur cette base seulement** : les autres bases et utilisateurs ne sont pas touchés ;
3. arrête le service, sauvegarde `config.json` et `data/state.json` (copies datées `.avant-mariadb-…`), ajoute les blocs `db` et `sejour` à la config ;
4. reprend les données du fichier dans la base (dans une transaction : tout ou rien) et redémarre. En cas d'échec, l'ancienne config est remise et le serveur repart sur le fichier.

Relancer le script ne fait rien si la config a déjà un bloc `db`.

**Modèle** : chaque donnée est rattachée à un **séjour** (table `sejours`, choisi par la clé `sejour` de la config), pour en enchaîner plusieurs sans mélanger les comptes.

| Table | Contenu |
|---|---|
| `sejours` | Un séjour : `slug`, nom, dates, participants (JSON : id et dates de chacun) |
| `ops` | Journal de toutes les actions du séjour, dans l'ordre (`seq`) : la référence |
| `snapshots` | Photo de l'état calculé toutes les 100 actions et à chaque arrêt (les 5 dernières) : au démarrage, on part de la dernière et on rejoue les actions suivantes |
| `positions` | Tous les points GPS, sans limite de durée (le serveur n'en garde que 48 h en mémoire) |
| `kv` | Petits états du serveur (achievements vus, stats archivées, rappels envoyés) ; `sejour_id = 0` pour les abonnements push |
| `audit` | Journal de l'écran Admin |

**Évolutions de la base** : le schéma porte un numéro de version (`kv`, `sejour_id = 0`, clé `schemaVersion`). Au démarrage, le serveur applique dans l'ordre les migrations de `server/store.js` (`MIGRATIONS`) qu'il n'a pas encore faites, et l'écrit dans le journal. Pour changer la base, on ajoute une migration à la fin de la liste, sans jamais modifier une migration déjà publiée. Aucune commande à lancer : `genepi-update` suffit.

**Plusieurs séjours, plusieurs bandes** : les comptes (`users`) servent d'un séjour à l'autre ; chaque séjour dit qui en est. Pour passer au séjour suivant :

```json
"sejour": {
  "slug": "2027-03-Valfrejus",
  "name": "Valfréjus mars 2027",
  "participants": [
    { "id": "pote1", "from": "2027-03-13", "until": "2027-03-20" },
    "pote2"
  ]
}
```

puis `systemctl restart genepi-ops`. Un nouveau `slug` crée un séjour vierge (comptes, tournées, stats à zéro) ; les séjours d'avant restent entiers dans la base, et on y revient en remettant leur `slug`. Seuls les participants peuvent se connecter et apparaissent dans l'appli. Un nouveau pote = un compte de plus dans `users` (avec son `code`) et une ligne dans `participants`. Sans `participants`, tous les comptes sont du séjour (avec leurs dates `from`/`until`), comme avant la 1.8.

**Renommer le séjour en cours** sans perdre ses données : mettre le nouveau `slug` et l'ancien dans `renamedFrom` (ex. `"renamedFrom": "valfrejus-2027"`), puis redémarrer. Le journal affiche « séjour renommé ». On peut laisser `renamedFrom` ensuite, il ne sert plus.

Le serveur travaille en mémoire et écrit dans la base en arrière-plan, dans l'ordre. Si la base ne répond plus, l'appli continue de marcher, les écritures attendent et repartent dès son retour (l'écran Admin affiche les écritures en attente). Un arrêt propre attend que tout soit écrit.

**Revenir au fichier** : remettre la copie `config.json.avant-mariadb-…` et redémarrer. Ce qui a changé depuis la bascule n'est alors pas dans le fichier. Une version d'avant la 0.1.22 (`genepi-rollback`) ignore la base de la même façon.

Cloudflare : enregistrement A en mode proxy (nuage orange). Les WebSockets passent sans réglage. Une erreur **526** veut dire que le certificat d'origine n'est pas valide : voir `deploy/README-proxy.md`.

---

## Configuration du serveur

`server/config.json` (droits 600, jamais dans le dépôt). Modèle : `deploy/config.example.json`. `node server/gen-config.js` en crée un avec des secrets neufs.

| Clé | Rôle |
|---|---|
| `port`, `host` | Écoute du serveur (par défaut `127.0.0.1:8787`) |
| `secret` | Clé de signature des sessions |
| `users[]` | Les comptes : `id`, `name`, `emoji`, `code` (code perso de connexion), `from` / `until` (jours de présence par défaut, remplaçables séjour par séjour dans `sejour.participants`) |
| `inviteCode` | Code commun, utilisé seulement pour un pote sans `code` perso |
| `appart` | `lat`, `lon`, `radius` : zone où le partage de position se coupe et où l'alerte ne se déclenche pas |
| `skiHours` | Heures de ski, en heures décimales (ex. `[8.5, 17.5]`) |
| `gpsFrom`, `gpsUntil` | Dates (AAAA-MM-JJ) où le GPS des téléphones peut tourner. Par défaut : la première date `from` et la dernière `until` des comptes. Hors de ces dates, et hors `skiHours` (± 15 min), le GPS est coupé pour la batterie. Mettre `gpsFrom` plus tôt pour un test avant le séjour |
| `domain` | Rectangle du domaine skiable (alerte d'immobilité, stats de ski). `minAlt` (1480) : altitude sous laquelle rien ne compte comme du ski ; `liftAlt` (1750) : altitude à dépasser dans la journée pour avoir des stats |
| `mapCenter`, `meteoPoint` | Centre de la carte, point météo |
| `phones[]` | Numéros affichés dans l'écran SOS |
| `places[]` | Lieux proposés pour les RDV |
| `vapid` | Clés des notifications push web (iPhone) |
| `githubToken`, `githubRepo` | Envoi des logs en issues GitHub, par le serveur seulement (aucun jeton sur les téléphones). Token fine-grained limité au dépôt, permission **Issues : Read and write**. Si GitHub refuse ou si le jeton manque, les logs sont gardés dans `data/logs/` sur le serveur et l'écran admin le signale |
| `seed[]` | Ops appliquées au premier démarrage (ex. dépenses déjà faites) |
| `avalancheUrl`, `webcamUrl`, `pistesUrl` | Liens du bulletin |
| `users[].person` | `false` pour un compte qui n'est pas une personne (téléphone qui reste dans la voiture, tablette de l'appart…) : il se connecte et apparaît sur le radar, mais ne compte ni dans les comptes, ni dans le Génépi, ni dans les classements et achievements, ni au Loto, ni dans Tricount, ni dans l'alerte d'immobilité. Sans ce réglage, un compte dont l'emoji est un véhicule, une maison ou un appareil (🚗 🚙 🏠 🏡 📱 💻 …) est traité pareil ; `person: true` force le contraire |
| `admins` | Ids des comptes qui peuvent calibrer les bars et ouvrir l'écran 🛠️ Admin (par défaut : le premier de `users`) |
| `achievementNames` | Renommages perso d'achievements (`{ "id": "Nom" }`), gardés hors du dépôt |
| `customAchievements` | Achievements perso à base de règles, gardés hors du dépôt (voir ci-dessous) |
| `planImage` | Chemin du plan des pistes (JPEG, par défaut `data/plan.jpg`). Image sous droits : jamais dans le dépôt |
| `planSeeds` | Points de départ approximatifs du calage du plan (`[{ x, y, lat, lon, label }]`), utilisés tant qu'il y a moins de 3 points calés depuis l'appli |
| `db` | Connexion MariaDB : `socketPath` (ou `host`/`port`), `user`, `password`, `database`. Absent : stockage dans `data/state.json`. Rempli par `genepi-db-setup` |
| `exportDir`, `exportKeepDays` | Export quotidien des comptes à 6 h : dossier (par défaut `data/exports`, un sous-dossier daté par jour) et durée de conservation (60 jours) |
| `webhookSecret` | Secret partagé avec le webhook GitHub de mise à jour automatique (créé par `genepi-update`, affiché par `genepi-webhook-info`) |
| `updateTrigger` | Fichier de demande de mise à jour déposé par le webhook (par défaut `/var/lib/genepi-ops/trigger/update`, surveillé par `genepi-autoupdate.path`) |
| `sejour` | Séjour courant : `slug` (identifiant stable, ex. `2027-01-Valfrejus`), `name`, `participants` (ids des comptes, ou `{ id, from, until }` pour des dates propres à ce séjour), `renamedFrom` (ancien `slug`, pour renommer sans perdre les données), `from`/`until` facultatifs. Changer de `slug` = repartir sur un séjour vierge, l'ancien reste en base. Voir « Plusieurs séjours » plus haut |
| `pistes` | Onglet Pistes, tout est facultatif : `{ station, bulletinUrl, mapId, liveUrl, periods }`. `periods` remplace les horaires de la station : `[{ from, until, open, close, gondolaUp, gondolaDown }]` (dates AAAA-MM-JJ, heures HH:MM). `mapId` = identifiant de la carte interactive Lumiplay, si on le connaît (sinon le bulletin suffit) |
| `webcams` | Caméras de l'onglet Webcam (`[{ id, name, alt, page, history }]`, `page` = page Skaping de la caméra). Par défaut : les 4 caméras de Valfréjus, Punta Bagna avec historique |
| `comptesCsv` | Chemin du tableur des comptes tenu à jour (par défaut `data/comptes.csv`) |
| `tricount` | Synchro avec un groupe Tricount : `{ link, members, pollSec, userAgent, enabled }`. `link` = lien de partage du groupe (**seulement ici, jamais dans le dépôt**), `members` = `{ "<id du compte>": "<nom dans Tricount>" }` si les noms diffèrent, `pollSec` = intervalle (300 s par défaut). Voir « Synchro Tricount » |

### Achievements perso (`customAchievements`)

Les private jokes n'ont rien à faire dans un dépôt public : on les décrit dans la config du serveur, qui ne les envoie qu'aux téléphones connectés. Ils restent secrets (❓) comme les autres jusqu'au premier déblocage, avec animation et notif.

```json
"customAchievements": [
  { "id": "exemple", "emoji": "🧦", "name": "Chaussette perdue", "desc": "Acheter des chaussettes sur place", "goal": 1,
    "rule": { "on": "expense", "match": "chaussette" } }
]
```

| Clé de `rule` | Effet |
|---|---|
| `on` | `expense`, `moment`, `rdv`, `sos` ou `tournee` |
| `who` | Champ qui désigne la personne (défaut : `payer`, `user`, `by`, `user`, et pour les tournées « a bu »). `for` = fait partie des bénéficiaires |
| `match`, `field` | Regex (insensible à la casse) sur le libellé de la dépense ou le lieu du RDV, ou sur un autre champ |
| `cat`, `kind`, `venue`, `photo`, `minAmount` | Filtres : catégorie, type de tournée, bar, avec photo de soi, montant minimum |
| `hours` | `[de, à]` en heure de Paris, passe minuit si `de > à` |
| `dateMatch` | Regex sur la date `AAAA-MM-JJ` |
| `agg` | `count` (défaut), `sum` (montant), `maxPerDay`, `days` (jours distincts) |

Changer le `code` d'un pote déconnecte l'appareil qui l'utilisait. Après une modification : `systemctl restart genepi-ops`.

---

## Synchro Tricount (API non officielle)

> ⚠️ **Tricount n'a pas d'API publique.** Cette synchro utilise l'API **privée** de l'appli Android Tricount (bunq), trouvée par rétro-ingénierie et documentée par d'autres projets open source. Elle n'est ni officielle ni garantie : bunq peut la changer ou la couper du jour au lendemain. Dans ce cas la synchro s'arrête proprement (erreur visible dans l'admin), l'appli continue de compter toute seule et l'export quotidien de 6 h reste là.

**Projets à suivre** (c'est là qu'on verra en premier si l'API bouge) :

- [elrandar/tricount-api](https://github.com/elrandar/tricount-api) : client Python complet (lecture **et** écriture), rétro-ingénierie de l'appli Android, avec un test automatique quotidien de l'API ([documentation](https://elrandar.github.io/tricount-api/), [versions](https://github.com/elrandar/tricount-api/releases), paquet PyPI `tricount-api`). C'est la base principale de `server/tricount.js` : connexion, format des entrées, création, modification, suppression.
- [wenceslas-sanchez/tricount-extractor](https://github.com/wenceslas-sanchez/tricount-extractor) : extracteur en lecture seule (export d'un groupe), même API.

**Ce que fait le serveur** (`server/tricount.js`) :

- **Tricount est la caisse.** Toutes les 5 min (et ~10 s après chaque dépense saisie), le serveur réconcilie les deux côtés :
  - une dépense ou une **tournée payée** saisie dans l'appli est **créée dans Tricount** (parts au centime près, loyer au prorata des nuits compris) ;
  - une dépense saisie ou **modifiée dans Tricount** arrive dans l'appli avec ses **parts exactes** (pastille « Tricount ») ;
  - une **suppression** d'un côté est répercutée de l'autre.
  - En cas de modification des deux côtés : Tricount gagne pour les dépenses, l'appli gagne pour les tournées (prix et buveurs se règlent dans l'onglet Génépi).
- **Sécurités** :
  - **Zéro doublon** : chaque ligne de l'appli reçoit un identifiant Tricount (UUID) dérivé de son id. Si le serveur plante entre l'envoi et l'enregistrement, la synchro suivante retrouve l'entrée au lieu d'en créer une deuxième. Une ligne = une entrée, vérifié à chaque passage.
  - **Doublons probables** dans Tricount (même jour, montant, payeur et libellé) signalés dans l'admin, jamais supprimés automatiquement.
  - **Suppressions en masse bloquées** : plus de 2 suppressions dans un même passage, rien n'est supprimé tant que l'admin n'a pas choisi « Valider » ou « Tout garder ».
  - **Contrôle d'intégrité** après chaque passage : Tricount est relu et le **solde de chacun doit être identique au centime** des deux côtés, sinon ⚠️ dans l'admin et sur l'onglet Comptes.
  - **Remise à zéro** de l'appli : rien n'est effacé dans Tricount, les entrées déjà envoyées y restent et ne reviennent pas dans l'appli.
  - Membres Tricount non reconnus, autre devise, entrées d'argent : ligne mise de côté et signalée, jamais devinée.
- Le serveur rejoint le groupe avec son lien comme un téléphone de plus, sous un « appareil » à lui. Sa clé et sa session sont dans `data/tricount-auth.json` (privé, hors dépôt).

**Brancher un groupe** : dans `server/config.json` sur le serveur (jamais dans le dépôt) :

```json
"tricount": { "link": "https://tricount.com/<jeton du groupe>", "members": { "<id du compte>": "<nom dans Tricount>" } }
```

puis `systemctl restart genepi-ops`. Les comptes sont reliés aux membres Tricount par leur nom (sans accents ni majuscules) ; `members` ne sert que si les noms diffèrent. Changer de `link` = repartir de zéro avec le nouveau groupe.

**Si ça casse** : l'admin affiche l'erreur. Une erreur « Please update your app » veut dire que bunq refuse la version d'appli simulée : mettre à jour `tricount.userAgent` (format `com.bunq.tricount.android:RELEASE:<version>:<build>:ANDROID:13:C`, voir le projet tricount-api qui suit les versions) puis redémarrer. Pour couper la synchro sans perdre la config : `"enabled": false`.

---

## Compiler et publier l'APK

Les versions Android (téléphone et montre) sont compilées, signées et publiées **depuis SuperNAS**, par un script local qui part toujours d'un clone neuf de `main`. Il vérifie la signature, l'identifiant et la version avant de créer la release `v<version>` (version prise dans `package.json`).

- **Branches** : `.github/workflows/android.yml` compile l'APK en artefact, sans rien publier.
- **iPhone** : `.github/workflows/ios.yml` compile à chaque push sur `main`, attend la release créée par SuperNAS (20 min au plus) et y ajoute l'IPA.
- **Secours** si SuperNAS est indisponible : lancer à la main le workflow Android ou montre sur `main` (« Run workflow »). Il signe avec les **secrets GitHub** (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) et publie.

`versionCode` = majeur × 10000 + mineur × 100 + correctif.

**Sortir une version** : monter `version` dans `package.json`, ajouter l'entrée du changelog ci-dessous, pousser sur `main`, puis lancer la publication sur SuperNAS. Les téléphones la proposent au démarrage suivant.

**Appli montre** : publiée depuis SuperNAS elle aussi, `.github/workflows/wear.yml` ne sert que de secours. Projet Gradle à part (Java, sans Capacitor), sa propre version (`montreVersion` dans `wear/app/build.gradle`), même clé de signature. Elle sort en **préversion** `montre-v<version>` : l'appli téléphone (qui lit `releases/latest`) et le webhook du serveur l'ignorent. Inversement, les workflows du téléphone ignorent `wear/`.

Le dépôt est en objets **SHA-256** : `actions/checkout` ne sait pas le récupérer, d'où le `git clone` manuel dans le workflow.

---

## Développement local

```bash
npm install
(cd server && npm install && node gen-config.js)   # crée server/config.json
npm run server &                                    # API + WebSocket sur :8787
npm run dev                                         # web app sur :5173 (proxy vers :8787)
```

Android : `npm run sync` puis ouvrir `android/` dans Android Studio. Capacitor 9 demande Node 24.

---

## Logs et débogage

- L'appli garde les 500 dernières lignes de log (console + erreurs). Les coordonnées GPS et le jeton sont masqués.
- Plus > **Envoyer les logs** : le serveur crée une issue GitHub avec l'étiquette `logs` (avec la version, l'appareil et une note facultative). Il faut `githubToken` dans la config.
- Côté serveur : `journalctl -u genepi-ops -f`.

---

## Vie privée et sécurité

- Appli réservée à la bande : connexion par **code perso**, comparé en temps constant. **3 codes faux = 15 min de blocage** pour l'adresse IP (plus un filet global si ça tambourine de partout) ; les téléphones déjà connectés ne sont jamais bloqués. Les codes ne sont jamais renvoyés aux téléphones.
- Positions effacées après 48 h. Partage coupé hors heures de ski, à l'appart, ou à la main.
- Photos servies uniquement aux connectés.
- HTTPS de bout en bout (Cloudflare + certificat d'origine).
- Aucune donnée perso ni clé dans ce dépôt public.
- Le lien du groupe Tricount ne vit que dans la config du serveur ; le serveur seul parle à Tricount (API non officielle, voir plus haut).

---

## Arborescence

```
src/            interface (main.js, api.js, native.js, log.js, ui.js, views/)
shared/         réducteur et calculs communs téléphone/serveur
server/         serveur Node (server.js, store.js pour le stockage, tricount.js pour la synchro Tricount, imports.js pour les traces importées, migrate-to-mariadb.js, gen-config.js)
public/         icônes, manifeste, service worker
android/        projet Capacitor Android
wear/           appli montre Wear OS (Java, projet Gradle à part)
deploy/         install.sh, mariadb-setup.sh, autoupdate.sh (+ unités genepi-autoupdate), vhosts Apache/nginx, service systemd, config exemple
.github/        workflows de compilation (APK téléphone, IPA iPhone, APK montre)
```

---

## Changelog

Heures en heure de Paris (heure de publication de la version). Jusqu'à la 0.1.23, les versions étaient numérotées 0.1.x ; depuis la 1.0, un numéro par sortie (1.0, 1.1, 1.2…).

### 1.23 — 2 janvier 2027 à 14 h 52
- ⛷️ **Le classement du jour ne compte que le ski.** Le trajet en voiture était compté (390 km et 1 380 m de dénivelé avant même d'avoir chaussé). Il faut maintenant être autour du domaine, au-dessus de 1 480 m, et être monté au-dessus de 1 750 m dans la journée ; sinon, le classement reste vide. Réglable avec `minAlt` et `liftAlt` dans `domain` (config du serveur).
- Les journées déjà archivées sans ski sont masquées, et une trace importée sans ski sur le domaine est refusée.

### 1.22 — 2 janvier 2027 à 12 h 57
- 🔔 **Notifs Android même appli fermée** (RDV, SOS, alertes, messages du tchat, tournées, achievements). Jusqu'ici, c'était l'écran de l'appli qui les affichait : dès qu'on la glissait hors des applis récentes, tout s'arrêtait et plus rien n'arrivait. Un petit service indépendant s'en charge maintenant, sans GPS ni Firebase ; il repart tout seul après un redémarrage du téléphone ou une mise à jour, et rattrape ce qui a été manqué hors réseau.
- 🔋 L'appli demande une fois l'autorisation de rester active en arrière-plan (sans elle, Samsung finit par l'endormir).
- 🧪 Plus › Réglages › **Notifications** (Android) : dit si tout est bon, répare ce qui manque, et envoie une notif d'essai 15 s plus tard.
- La notification « connecté à la bande… GPS coupé, position non partagée » prêtait à confusion : elle devient « radar en pause », seulement entre deux journées de ski. Le passage de la pause au ski ne coupe plus le service de position.
- Un abonnement push d'iPhone sur le même compte ne fait plus taire le téléphone Android.

### 1.21 — 30 décembre 2026 à 21 h 10
- 💬 **Tchat de la bande** : bouton bulle en haut, à côté de SOS, avec une pastille des messages non lus. Messages rapides en un appui (gants compatibles) et texte libre jusqu'à 300 caractères. Les autres reçoivent une notif ; la toucher ouvre le tchat.
- 🚽 Message rapide « Aller-retour appart, partez sans moi », pour ne pas se faire attendre au télésiège.
- Même fil que les messages rapides de la montre (op `msg.add`) : le serveur en garde maintenant 200.

### 1.20 — 30 décembre 2026 à 19 h 57
- 🪵 **Envoyer les logs marche pour tout le monde** : personne n'a besoin de jeton sur son téléphone, c'est toujours le serveur qui ouvre l'issue GitHub avec le sien. Si GitHub refuse ce jeton (« Resource not accessible by personal access token » : il lui manque le droit Issues en écriture) ou s'il manque, les logs ne sont plus perdus : le serveur les garde dans `data/logs/`, le téléphone affiche « Logs reçus par le serveur », et l'écran admin indique combien attendent et pourquoi.
- Nouvel essai sans l'étiquette `logs` quand GitHub la refuse.

### 1.19 — 29 décembre 2026 à 18 h 35
- 🎬 **Le film de mars 2026** en haut de l'onglet Plus : lecteur plein cadre, en portrait, avec une version pour l'écran de la voiture (à regarder à l'arrêt) et une pour les téléphones, choisie toute seule.
- Le film se lit en ligne (environ 155 Mo par lecture) et reste sur le serveur, réservé aux comptes du séjour : il n'est pas dans ce dépôt.

### 1.18 — 28 décembre 2026 à 18 h 03
- 🚗 **Mode voiture** (Plus › Voiture) : écran à gros chiffres avec la route restante jusqu'à Valfréjus, l'heure d'arrivée, la conso moyenne et la part roulée en électrique. S'adapte à un écran large, au téléphone et à l'écran partagé.
- 🔌 **Adaptateur OBD Bluetooth** (Android, ELM327 classique ou BLE), en **lecture seule**. Reconnexion automatique, trajet gardé si l'appli ou le contact se coupe.
- Mode démo pour voir l'écran sans la voiture, et relevé de tout ce que la voiture sait dire (dans les logs).
- Les APK compilés hors de `main` ne sont plus publiés en release.

### 1.17 — 25 décembre 2026 à 15 h 21
- 🚗 **Comptes qui ne sont pas des personnes** (la voiture, l'appart) : ils se connectent toujours et restent visibles sur le radar (pratique pour retrouver la voiture), mais ils disparaissent des comptes (payeur, « pour qui », soldes, export, Tricount), du compteur de Génépi et des tournées, des achievements, du classement du jour, du Loto Lose et de l'alerte d'immobilité (une voiture garée ne déclenche plus d'alerte).
- Repérés tout seuls par leur emoji (🚗, 🏠…), ou par `person: false` dans la config du serveur. Connecté en tant que voiture, l'appli propose un vrai pote comme payeur par défaut.

### 1.16 — 24 décembre 2026 à 19 h 22
- 📥 **Importer une trace d'une autre appli** dans le classement du jour (Radar) : Strava, Garmin, Coros, Suunto, Polar, Google Maps Timeline, Slopes, Komoot… Formats GPX, TCX, FIT, KML et JSON Timeline, compressés ou non. Le serveur calcule km, dénivelé, altitude max et temps de ski jour par jour, et ces stats remplacent celles du radar quand elles en disent plus (pastille 📥 et nom de l'appli dans le tableau).
- Mode d'emploi intégré pour récupérer le fichier de chaque appli. Seuls les jours du séjour et les points du domaine skiable sont gardés ; la remise à zéro « stats de ski » efface aussi les traces importées.
- Pas de connexion directe à Strava : depuis fin 2024, son contrat d'API interdit d'afficher les données d'un utilisateur à d'autres personnes, donc pas de classement entre potes possible par ce chemin.

### 1.15 — 19 décembre 2026 à 12 h 49
- 📰 **Quoi de neuf en haut de la fenêtre de mise à jour** (Android et iPhone) : les nouveautés de la version, tirées de ce Changelog, avant le bouton « Mettre à jour ».
- **Plusieurs versions de retard** : toutes les versions manquées sont listées, de la plus récente à la plus ancienne. La plus récente est dépliée, les autres repliées (un toucher pour lire) ; au-delà de 6, une ligne résume le reste. Les entrées de la montre sont laissées de côté.
- Après la mise à jour (APK installé, web app rechargée), l'appli montre une fois « Version X installée » avec ce qui a changé depuis la version d'avant.

### 1.14 — 19 décembre 2026 à 10 h 46
- 🧾 **Synchro Tricount dans les deux sens** : Tricount devient la caisse. Les dépenses et tournées payées saisies dans l'appli sont créées dans Tricount, celles saisies ou modifiées dans Tricount arrivent dans l'appli avec leurs parts exactes, les suppressions suivent des deux côtés. Toutes les 5 min, et ~10 s après une saisie.
- ⚠️ Repose sur l'**API non officielle** de l'appli Android Tricount, trouvée par d'autres ([elrandar/tricount-api](https://github.com/elrandar/tricount-api), [wenceslas-sanchez/tricount-extractor](https://github.com/wenceslas-sanchez/tricount-extractor)) : voir la section « Synchro Tricount ».
- Sécurités : zéro doublon (identifiant Tricount dérivé de chaque ligne, retrouvé même après un plantage), doublons probables signalés, suppressions en masse bloquées jusqu'à validation, soldes comparés au centime après chaque passage, remise à zéro sans effet sur Tricount.
- Comptes : pastille « Tricount » sur les lignes venues de Tricount, « ✓ Tricount » sur celles envoyées, état de la synchro sous les soldes. Les parts exactes de Tricount sont respectées dans les soldes et l'export CSV.
- Admin : bloc Tricount (dernière synchro, intégrité, alertes, « Synchroniser maintenant », suppressions à valider).

### 1.13 — 19 décembre 2026 à 10 h 05
- 💾 **Export quotidien des comptes à 6 h** (heure de Paris) sur le serveur : `data/exports/AAAA-MM-JJ/` avec `comptes-<séjour>-<date>.csv` (s'ouvre dans Excel) et `etat-<séjour>-<date>.json` (soldes, remboursements, toutes les lignes et tout l'état partagé). Rattrapé au démarrage si le serveur était éteint à 6 h, 60 jours gardés (`exportDir`, `exportKeepDays`). Tricount ne sait pas importer de fichier (seulement un groupe Splitwise) : c'est une copie de secours lisible sans l'appli ni la base.
- Écran admin : dernier export et bouton « Exporter maintenant ».

### 1.12 — 18 décembre 2026 à 0 h 29
- 📷 **Webcams réparées** : seule Punta Bagna avait une image. Les autres caméras Skaping (Plateau d'Arrondaz, Petit Vallon, départ télécabine) publient leurs photos sans dossier `large/` dans l'adresse, que le serveur ne reconnaissait pas (« photo introuvable »). C'est corrigé, et le serveur récupère maintenant **toutes les caméras toutes les 10 min** (la photo n'est téléchargée que si elle a changé). L'appli demande aussi la photo d'une caméra jamais vue au lieu d'afficher un cadre vide.

### Montre 0.3 alpha — 18 décembre 2026 à 09 h 21
- 🔋 **Batterie** : GPS de l'écran Potes à 10 s au lieu de 5, en précision équilibrée, coupé tout seul après 3 min (bouton « Relancer le GPS ») ; plus de GPS sur l'écran SOS (dernière position connue) ; boussole lue ~5 fois/s au lieu de ~15 ; serveur interrogé toutes les 60 s sur l'accueil (30 s avant), 30 s sur Potes (15 s avant), plus du tout sur Tournée, Messages et Mise à jour ; pas de rechargement en revenant dans l'appli moins de 20 s après le dernier.

### Montre 0.2 alpha — 18 décembre 2026 à 08 h 46
- ⬆️ **Mise à jour intégrée de l'appli montre** : elle cherche la dernière préversion `montre-v…` sur GitHub au lancement, affiche un bouton sur l'accueil, télécharge l'APK et l'installe (PackageInstaller, avec confirmation la première fois). Recherche à la main en touchant la ligne de version. Rien ne change côté téléphone ni serveur.

### 1.11 + montre 0.1 alpha — 17 décembre 2026 à 23 h 30
- ⌚ **Première version de l'appli montre** (Wear OS, Galaxy Watch), dans `wear/` : tournée en deux taps avec compte à rebours qui vibre, messages rapides à la bande, boussole vers chaque pote (distance, altitude, âge de la position), écran du jour (dernière montée télécabine, météo, risque), SOS par appui long, tuile et raccourci « Tournée ! » pour le bouton Action. Publiée à part, en préversion `montre-v0.1`.
- 💬 **Messages rapides** (nouvelle op `msg.add`) : notif sur les téléphones (locale sur Android, push web sur iPhone), gardés côté serveur (50 derniers ; 200 depuis la 1.21).
- Serveur : `/api/montre`, un résumé léger pour la montre (potes, positions, RDV, SOS, alertes, messages, météo, horaires de la télécabine).
- Le webhook ignore les releases de la montre (préversions `montre-…`) : pas de mise à jour du serveur pour rien. Les builds téléphone et iPhone ignorent `wear/`.

### 1.10 — 15 décembre 2026 à 17 h 56
- 🤖 Première version installée par la **mise à jour automatique** (test du webhook GitHub de la 1.9).
- Écran admin : ligne « Mise à jour auto » avec le résultat de la dernière (heure, versions avant/après, ou retour arrière).

### 1.9 — 15 décembre 2026 à 16 h 56
- 🤖 **Mise à jour automatique du serveur** : à chaque nouvelle version publiée sur GitHub, un **webhook** prévient le serveur (signature HMAC vérifiée avec `webhookSecret`), qui dépose une demande ; une unité systemd en root (`genepi-autoupdate.path`) lance alors `genepi-update`, vérifie que le serveur répond, et **revient tout seul au commit d'avant** sinon. Plus besoin de lancer `genepi-update` à la main, sauf pour les changements de config.
- Nouvelles commandes : `genepi-autoupdate` (lancée par systemd) et `genepi-webhook-info` (URL et secret à coller dans GitHub). Le secret est créé au premier `genepi-update`.
- Doc et scripts : plus de `sudo` (on est root sur le serveur).

### 1.8 — 15 décembre 2026 à 13 h 11
- 🗄️ **Prêt pour plusieurs séjours avec des bandes différentes** (pas encore d'écran pour changer de séjour dans l'appli : ça se fait dans la config).
  - Les comptes (`users`) servent d'un séjour à l'autre ; chaque séjour liste ses **participants**, avec leurs dates si elles diffèrent (`sejour.participants`). Seuls eux se connectent, apparaissent et comptent dans les comptes et les stats. Les participants sont aussi enregistrés en base avec le séjour.
  - **Renommer le séjour en cours sans perdre ses données** : `sejour.renamedFrom` (ancien identifiant).
  - **Migrations numérotées de la base** : le serveur sait faire évoluer le schéma tout seul au démarrage, une fois et dans l'ordre (version dans `kv`). Première migration : la colonne `participants` de `sejours`.
  - Le séjour courant est envoyé à l'appli (`settings.sejour`), pour un futur choix du séjour.
  - Sans rien changer à la config, tout marche comme avant.

### 1.7 — 15 décembre 2026 à 10 h 23
- 🏠 **Loyer au prorata des nuits** : dans Comptes, une dépense de catégorie **Loyer** (ex-« Logement ») demande l'**arrivée et le départ de chacun** (préremplis avec les dates des comptes), affiche en direct les nuits et la part de chacun, et partage au prorata. Le détail de la dépense, les soldes, les remboursements et l'export CSV en tiennent compte (« Thib (10 nuits) »).
- 🧹 **Admin : remise à zéro avant le départ** (Plus › Admin › écran admin). On coche ce qu'on vide : stats de ski et positions, Génépi (tournées), comptes (sauf les dépenses de départ de la config, comme les 50 € de Génépi), moments/RDV/SOS/alertes/Loto/risque. Double confirmation. Ça part sur les 3 téléphones, les achievements repartent de zéro sans rafale de notifs, et les positions d'avant ne reviennent pas au redémarrage du serveur. Le calage du plan et des bars est gardé.

### 1.6 — 14 décembre 2026 à 21 h 46
- 🔔 **Notifs entre vous réparées** (cassées par la 1.5). En coupant le GPS hors heures de ski, la 1.5 coupait aussi le service qui garde l'appli Android en vie en arrière-plan : Android la gelait et plus aucune notif (RDV, SOS, tournées, Loto) n'arrivait. En plus, la connexion au serveur se mettait en veille au bout d'1 min.
  - Hors heures de ski, l'appli Android garde maintenant un **mode veille** : notification discrète « connecté à la bande », **sans GPS** (juste la position réseau toutes les 10 min, jamais partagée), ce qui la garde en vie pour les notifs pour un coût quasi nul.
  - La mise en veille de la connexion est supprimée.
  - Aux heures de ski, rien ne change par rapport à la 1.5 (GPS toutes les 15 s au lieu de chaque seconde).

### 1.5 — 14 décembre 2026 à 12 h 10
- 🔋 **Batterie** : l'appli Android tenait le GPS en haute précision **une fois par seconde, 24 h/24**, même chez soi en décembre. Maintenant :
  - le GPS ne tourne **que pendant le séjour** (`gpsFrom` / `gpsUntil`, par défaut les dates des comptes) **et aux heures de ski** (± 15 min), partage activé ; le reste du temps il est coupé et la notification « radar actif » disparaît. Il se relance tout seul (vérification toutes les 5 min et à chaque ouverture) ;
  - pendant le ski, une mesure toutes les **15 s** au lieu de chaque seconde, livrées par paquets (la puce GPS dort entre deux), sans changer le rythme d'envoi (2 min) ni l'alerte « immobile ». Réglage appliqué au plugin GPS par `scripts/patch-gps.cjs` à chaque `npm install` ;
  - appli en arrière-plan hors heures de ski : la connexion au serveur se met **en veille au bout d'1 min** (retiré en 1.6 : ça coupait les notifs) ;
  - l'écran n'est plus redessiné quand l'appli est en arrière-plan (il l'était à chaque position reçue et toutes les 30 s à cause de la file des photos) ; les rafraîchissements périodiques (classement, webcam, pistes, compte à rebours) s'arrêtent écran caché.

### 1.4 — 14 décembre 2026 à 9 h 55
- 🚡 **Nouvel onglet Pistes** dans la barre du bas (7 onglets, libellés resserrés pour tenir sur les petits écrans).
- ⏱️ Tout en haut, **le compte à rebours avant la dernière montée de la télécabine**, en gros et en couleur : **vert** s'il reste plus d'1 h, **orange** entre 20 min et 1 h, **rouge** (qui pulse) sous 20 min. Minutes et secondes sous l'heure. Puis, une fois passée, la fermeture des remontées et la dernière descente (en rouge). Avant l'ouverture : « ouvrent à 9 h » ; après : « Fermé, l'heure du génépi a sonné » ; hors saison : date d'ouverture.
- Horaires officiels de Valfréjus 2026-2027 intégrés (valables même sans réseau), remplaçables dans la config (`pistes.periods`).
- 🎿 **État des remontées et des pistes** (ouvert, fermé, prévu, hors saison, horaires du jour), triés ouverts d'abord, pistes avec leur couleur. Le serveur lit le bulletin Lumiplan de la station toutes les 10 min (7 h à 19 h) et à la demande ; l'écran admin montre la source et les erreurs.
- Bouton « Plan des pistes en direct » (carte interactive de la station). Le bouton « Pistes » de la Météo ouvre maintenant ce nouvel onglet.

### 1.3 — 14 décembre 2026 à 9 h 13
- 📷 Webcam : le **panorama de Punta Bagna** (image ~5 fois plus large que haute) n'occupait plus qu'une bande en haut du cadre. Il prend maintenant toute la hauteur du cadre et **défile du doigt** de gauche à droite (centré à l'ouverture, position gardée quand on fait défiler les heures). Les photos normales s'affichent en entier, sans vide dessous.

### 1.2 — 14 décembre 2026 à 8 h 07
- 📷 **Onglet Webcam** : la webcam Skaping de **Punta Bagna** en grand, avec un curseur pour revoir les photos du jour et de la veille, plein écran au toucher, et les autres caméras de Valfréjus en un tap. Le serveur récupère les photos toutes les 10 min (6 h à 21 h) et les garde 2 jours dans `data/webcam/`.
- ☀️ La **notif météo de 8 h** ouvre directement l'onglet Webcam (notif locale Android et push de la web app iPhone).
- 🧹 **Checklist hors-piste retirée** (pas de hors-piste cette année).
- ⋯ **Onglet Plus allégé** : SOS et urgences, moments épiques, puis **Réglages** et **Admin** dans des pages à part.

### 1.1 — 13 décembre 2026 à 13 h 45
- 🐛 Radar sur la web app : le message disait « Ta position vient de ton appli iPhone » à tout le monde. Il nomme maintenant le bon appareil (« ton appli Android » ou « ton appli iPhone »), d'après l'appli native vue sur ce compte.

### 1.0 — 13 décembre 2026 à 13 h 00
- 🔢 **Version 1.0** et nouvelle numérotation : un numéro par sortie, 1.0, 1.1, 1.2… Cette version est la refonte publiée un temps sous le nom 0.1.24 (puis 0.25), renumérotée. La mise à jour dans l'appli la voit bien comme plus récente que les 0.x.
- 🎨 **Refonte de l'interface**, sur le modèle de l'appli Potes'n'Roll : toutes les fonctions sont là, rangées et dessinées au propre.
  - Palette « station de ski » : bleu glacier, neige, ardoise ; vert, bleu et rouge des pistes pour les états (soldes, synchro, alertes).
  - **Thème jour / nuit** : suit le mode sombre d'Android ou de l'iPhone, ou se choisit à la main (Comme le téléphone, Jour, Nuit) dans Plus › Apparence ou via l'icône palette en haut. Le **mode plein soleil** passe dans ce même écran.
  - Barre du haut : titre de l'onglet, état de la connexion, Apparence et SOS. Barre d'onglets en bas avec de vraies icônes et l'onglet actif surligné.
  - Onglet **Plus** en menus façon réglages du téléphone (Sécurité, Moments épiques, Appli, Admin, Compte), avec interrupteurs. Bars et calage du plan dans leurs propres feuilles.
  - Écran de connexion, feuilles du bas, boutons, listes, champs, carte (boutons flottants Plan / Carte et Me localiser), podium du Loto Lose et bulletin redessinés.

### 0.1.23 — 13 décembre 2026 à 4 h 12
- 🔧 `genepi-update` récupère le dépôt **avant** de lancer le script d'installation, et lance donc toujours le plus récent. Avant, il lançait celui de la version déjà installée : une nouvelle commande (comme `genepi-db-setup`) n'apparaissait qu'à la mise à jour suivante.

### 0.1.22 — 13 décembre 2026 à 4 h 04
- 🗄️ **MariaDB** : le serveur peut stocker ses données dans MariaDB au lieu du fichier `data/state.json`, avec un modèle pensé pour **plusieurs séjours** (chaque donnée rattachée à un séjour). Voir [Base de données](#base-de-données-mariadb).
  - Journal complet des actions + photos régulières de l'état : redémarrage rapide, rien de perdu après un crash (les actions depuis la dernière photo sont rejouées).
  - Toutes les positions GPS sont gardées en base (plus seulement 48 h), pour des stats sur plusieurs séjours plus tard.
  - Base injoignable : l'appli continue, les écritures attendent et repartent toutes seules. L'écran Admin affiche le stockage utilisé et les écritures en attente.
  - Commande **`sudo genepi-db-setup`** : crée une base et un utilisateur dédiés (sans toucher aux autres bases), reprend les données du fichier, et revient en arrière tout seul en cas d'échec.
  - Sans bloc `db` dans la config, rien ne change : le fichier JSON reste utilisé.

### 0.1.21 — 13 décembre 2026 à 3 h 51
- ⚡ **Optimisations**, sans changement de fonctionnement :
  - Appli : seul l'onglet affiché est redessiné quand quelque chose bouge ; les autres se mettent à jour à l'ouverture. Avant, chaque position GPS reçue redessinait les 5 onglets.
  - Appli : les achievements ne sont recalculés que quand l'état partagé change (plus à chaque position GPS). Cache local écrit au plus toutes les 1,5 s, et tout de suite quand l'appli passe en fond.
  - Heure de Paris : formateur créé une seule fois (stats de ski environ 10 fois plus rapides à calculer).
  - Serveur : une simple position GPS déclenche la sauvegarde 5 s plus tard au lieu de 0,5 s (le fichier d'état est réécrit avec fsync bien moins souvent) ; un arrêt propre écrit toujours tout.
  - Serveur : achievements recalculés une fois par lot d'actions (et plus une fois par action), sauvegarde seulement s'ils changent.
  - Serveur : push web envoyés à tous les téléphones en parallèle ; plan des pistes et photos envoyés en flux, sans bloquer le serveur.

### 0.1.20 — 13 décembre 2026 à 1 h 28
- 🎱 Loto Lose : **podium inversé**. Le 1er loser (le grand perdant) est sur la marche la plus basse, le 3e loser (le presque gagnant) sur la plus haute, de gauche à droite. Les points ne changent pas.

### 0.1.19 — 13 décembre 2026 à 1 h 19
- 🎱 **Loto Lose** (onglet Génépi) : tous les soirs vers 19 h au Celtic, on note le **podium des losers** (🥇 1er loser = le plus gros loser, 🥈 2e, 🥉 3e), avec un commentaire du soir.
  - Podium de la dernière soirée en marches, classement général (1er loser = 3 pts de lose, 2e = 2, 3e = 1), nombre de 🥇🥈🥉 par pote, plus longue série de 1er loser d'affilée 🔥, historique modifiable.
  - Notif à toute la bande quand le podium est posté.
  - Rappel à 18 h 45 chaque soir du séjour (à partir du 2 janvier) : push web, et notif locale programmée sur Android.
  - Réglable dans la config serveur : `lotoFrom`, `lotoUntil`, `lotoTime`, `lotoRemind`, `lotoPlace`.

### 0.1.18 — 12 décembre 2026 à 20 h 23
- 🍏📲 **iPhone en duo natif + web app** sur le même compte : l'appli native s'occupe du GPS en arrière-plan, la web app de l'écran d'accueil reçoit les push.
  - La web app coupe son GPS quand l'appli native du même compte a donné signe de vie depuis moins de 36 h (« 📱 Ta position vient de ton appli iPhone »).
  - Pas de notifs en double : quand la web app iPhone est abonnée aux push, l'appli native ne déclenche plus de notifs locales (bandeau dans l'appli seulement), et la notif de 8 h passe par le serveur. Côté web app, plus de notif locale en plus du push.
  - Sur iPhone, la web app guide l'**ajout à l'écran d'accueil** puis l'**activation des notifs** (rappel le lendemain si « Plus tard »).
- Le serveur reconnaît la plateforme réelle de chaque appli (android, ios, web) dans l'écran Admin.

### 0.1.17 — 12 décembre 2026 à 20 h 13
- 🍏 **Version iPhone native** : nouveau build GitHub Actions sur macOS qui publie un **IPA non signé** dans la même release que l'APK, à installer avec Sideloadly. GPS en arrière-plan, caméra et notifs locales déclarés. Sur iPhone, l'appli prévient d'une nouvelle version (réinstallation via Sideloadly).
- ☀️ **Mode plein soleil** (bouton ☀️ en haut) : fond blanc, texte noir, tout en grand, barre du bas et boutons utilisables avec des gants. Retenu d'un lancement à l'autre.
- 🆘 **SOS à maintenir 2 secondes** : la jauge se remplit, relâcher avant annule. Fini les SOS de poche.
- 📶 **Ligne de synchro sous le radar** : « Synchro il y a 2 min · ⏳ 3 modifs + 1 photo en attente ». Un tap relance l'envoi.
- 📸 **Photos de tournée jamais perdues** : gardées sur le téléphone (IndexedDB) jusqu'à l'envoi réussi, même après des heures sans réseau ou un redémarrage de l'appli.
- 🔒 **Jeton de connexion hors des adresses** : le temps réel s'authentifie par un premier message, et les photos et le plan se chargent avec le jeton dans l'en-tête. Il n'apparaît plus dans les logs d'Apache ni de Cloudflare. L'ancien mode reste accepté le temps que tout le monde mette à jour.
- 🛑 **Arrêt propre du serveur** : à l'arrêt (mise à jour, redémarrage), l'état en attente est écrit et synchronisé sur le disque avant de partir.
- ⏪ **`genepi-rollback`** : retour à la version précédente ou à une version précise, sans toucher aux données. `genepi-update` garde l'historique des déploiements.

### 0.1.16 — 12 décembre 2026 à 15 h 42
- 🐛 Plan des pistes : la carte topo passait **par-dessus** le plan dès que ses tuiles chargeaient (couches Leaflet mal isolées). Maintenant c'est l'un **ou** l'autre, jamais les deux.
- ◎ **Bouton « me localiser »** sur le plan et sur la carte. Sur le plan, si tu es à plus de 3 km de la station, pas d'extrapolation fantaisiste : « Tu es hors du domaine, à X km ». Sur la carte, ça centre sur toi où que tu sois.
- Les potes hors station ne sont plus dessinés n'importe où sur le plan : un bandeau « 🏙️ Hors station : … » les liste.

### 0.1.15 — 12 décembre 2026 à 15 h 30
- ⛷️ **Plan des pistes sur le radar** : les potes s'affichent sur le vrai plan de la station, recalé sur le GPS. C'est la vue par défaut, et un bouton façon Google Maps bascule vers la carte topo (le choix est retenu).
- Le plan est un panorama en perspective, pas une carte : le recalage passe par des points de contrôle (transformation affine + correction locale). Précision approximative au départ, de plus en plus juste à mesure qu'on cale des points.
- **Calage réservé à l'admin** (Plus › Réglages) : « 📍 Je suis ici » (GPS, sur place) ou « ⌨️ Coordonnées » (collées depuis Google Maps, faisable depuis le canapé), puis on touche l'endroit sur le plan. Points listés et supprimables, refusés côté serveur pour les autres.
- Image servie par le serveur derrière la connexion, jamais dans le dépôt.

### 0.1.14 — 12 décembre 2026 à 15 h 17
- 📦 **Mise à jour intégrée sur Android** : plus de détour par le navigateur. L'APK se télécharge dans l'appli avec une barre de progression (%, Mo), puis l'installeur Android s'ouvre directement. Au premier coup, Android demande d'autoriser Génépi Ops à installer des applis : l'appli ouvre le bon réglage et reprend toute seule au retour.
- Téléchargement annulable (« Plus tard »), bouton « Réessayer » en cas d'échec, vérification que le fichier est complet.
- ⚠️ Le passage à la 0.1.14 se fait encore à l'ancienne (téléchargement navigateur), puisque l'appli installée n'a pas encore ce code. Ensuite, c'est intégré.

### 0.1.13 — 12 décembre 2026 à 14 h 55
- 🛠️ **Écran Admin** (Plus › Réglages), visible et autorisé côté serveur pour les seuls `admins` :
  - journal des actions (dépenses, tournées, RDV, SOS, calibrages…), des connexions réussies, des codes faux et des refus, filtrable par type et par personne ;
  - état de chaque téléphone : dernière activité, version de l'appli, appareil, IP, dernière position, temps réel connecté, notifs push ;
  - connexions bloquées en cours, avec un bouton pour lever les blocages ;
  - santé du serveur : version, uptime, RAM, taille des données et des photos, compteurs.
- Le journal est gardé sur le serveur dans `data/audit.log` (5 000 dernières lignes).
- Les achievements sont maintenant vérifiés côté serveur après chaque action, pas seulement après les tournées : les achievements perso déclenchent aussi leur push.

### 0.1.12 — 12 décembre 2026 à 13 h 34
- 🤫 **Achievements perso** définis dans la config du serveur (`customAchievements`) : des règles simples sur les dépenses, les Moments épiques, les RDV, les SOS et les tournées. Ils ne sont jamais dans le dépôt, et ne partent qu'aux téléphones connectés.
- Secrets comme les autres jusqu'au premier déblocage, avec animation, notif et push web.

### 0.1.11 — 12 décembre 2026 à 13 h 29
- 🔒 Anti-bourrin : 3 codes faux et c'est **15 minutes de blocage** pour l'adresse IP (vraie IP via Cloudflare). Le compteur d'essais restants s'affiche à l'écran de connexion.
- Filet global : au-delà de 20 codes faux en 15 min toutes IP confondues, plus aucune nouvelle connexion pendant 15 min. Les téléphones déjà connectés continuent comme si de rien n'était.
- Les rafales d'essais en parallèle sont aussi bloquées.

### 0.1.10 — 12 décembre 2026 à 12 h 54
- **Calibrage des bars réservé à l'admin** : seuls les comptes listés dans `admins` (config serveur) voient les boutons « Je suis au … » et peuvent enregistrer l'emplacement des bars. Le serveur refuse les autres. La détection automatique du bar reste pour tout le monde.

### 0.1.9 — 11 décembre 2026 à 21 h 44
- Noms d'achievements personnalisables depuis la config du serveur (`achievementNames`, id → nom), pour les private jokes qui n'ont rien à faire dans un dépôt public.

### 0.1.8 — 11 décembre 2026 à 21 h 43
- Les achievements sont **secrets** : on ne voit que ceux que quelqu'un a déjà débloqués. Les autres s'affichent en ❓, sans nom, sans condition et sans progression. Seul le compteur global reste visible.

### 0.1.7 — 11 décembre 2026 à 20 h 40
- **Achievements** sur les tournées de shots, de Fart et de bière. Au déblocage : mini-animation (confettis, carte qui rebondit, vibration) et notif à toute la bande, y compris en push web sur iPhone.

### 0.1.6 — 11 décembre 2026 à 20 h 33
- **Tournée de bière : lieu détecté par GPS.** Au lancement, l'appli prend la position et choisit le bar calibré le plus proche (à moins de 80 m). Si la position est inconnue, si on est trop loin ou entre les deux bars, on choisit à la main.
- **Calibrage des bars** dans Plus > Réglages : un bouton « Je suis au Fart » et un « Je suis au Celtic » enregistrent la position actuelle, partagée avec toute la bande.

### 0.1.5 — 11 décembre 2026 à 20 h 32
- **Tournée de bière** (🍻) avec le choix du lieu : au Fart ou au Celtic. Les tarifs viendront sur place.
- **Classement du jour** (onglet Radar) : stats de ski « gros grain » calculées par le serveur à partir des points du radar, sans GPS en plus ni appli tierce. Pour chacun : km (remontées comprises), dénivelé descendu, altitude max et temps sur le domaine, avec les titres 👑 Roi du dénivelé, 🚀 Bouffeur de km et 🦅 Le plus haut. On peut voir aujourd'hui, hier et avant-hier. Les journées passées sont archivées, puisque les positions sont effacées au bout de 48 h.
- API : `/api/stats?date=AAAA-MM-JJ`.

### 0.1.4 — 11 décembre 2026 à 20 h 29
- La tournée « Fat au Fat » devient **tournée de Fart** (🍺).

### 0.1.3 — 11 décembre 2026 à 20 h 25
- **Tournée de Fart** : au lancement d'une tournée, on choisit entre 🥃 Génépi et 🍺 Fart. Le type apparaît dans la liste, le compte à rebours, la notif, le triptyque et les comptes. Pas de tarif pour l'instant.
- « Resto » retiré des lieux de RDV proposés par défaut.

### 0.1.2 — 11 décembre 2026 à 20 h 10
- **Tableur des comptes sur le serveur** : `data/comptes.csv` est réécrit à chaque dépense ou tournée (UTF-8 avec BOM, séparateur `;`, s'ouvre directement dans Excel ou LibreOffice). Il contient les dépenses, les soldes, qui rembourse qui et le compteur de Génépi. L'emplacement se règle avec `comptesCsv` dans la config.
- Téléchargement direct pour les connectés : `/api/comptes.csv`.
- L'export CSV de l'appli contient aussi les remboursements et le compteur de Génépi.

### 0.1.1 — 11 décembre 2026 à 19 h 11
- Un **code perso** par pote : on ne peut plus se connecter sous le nom d'un autre. La session est liée au code, et changer un code déconnecte l'appareil.
- Les codes ne sont plus jamais renvoyés aux téléphones. Une seconde d'attente après un code faux.
- Script serveur `deploy/install.sh` dans le dépôt : vhost Apache ajouté sans toucher aux autres sites (configtest avant et après, avec retour arrière), certificat Let's Encrypt, commande `genepi-update`.
- CI : clone manuel pour le dépôt en SHA-256.

### 0.1.0 — 11 décembre 2026 à 18 h 06
- Première version, avec toutes les fonctions du cahier des charges 0.1 : radar + RDV + alerte d'immobilité, comptes au prorata avec jauges et export, compteur de Génépi et badges, tournée de shots synchronisée avec triptyque, bulletin du matin, moments épiques, SOS et checklist hors-piste.
- Fonctionnement hors ligne avec file d'attente.
- Check de mise à jour au démarrage, envoi des logs vers GitHub.
- APK signé et publié automatiquement par GitHub Actions.
