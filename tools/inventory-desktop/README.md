# Cyber-Skill Collector — client graphique 0.4.2

Application locale React/shadcn embarquée dans Electron 45.4.1. L’utilisateur n’installe pas Node et ne saisit pas de commandes. Le client utilise le protocole Ed25519 du collecteur existant et la même base Supabase ; aucune base locale métier, aucun serveur GLPI ou Netdisco n’est ajouté.

Cette version génère les rapports GLPI Agent 1.21 du poste et découvre le périmètre réseau autorisé avec SNMP::Info. Elle ajoute la planification supervisée et la reprise à l’ouverture de session, tout en conservant l’association, l’examen et la transmission manuelle. Les installateurs sont des préversions qualifiées sur Windows x64, macOS Apple Silicon et Ubuntu x64 ; ils ne disposent pas encore des signatures de diffusion Windows et de la notarisation Apple.

## Parcours utilisateur

1. Installer puis ouvrir l’application. Sur macOS, ouvrir le DMG et déplacer Cyber-Skill Collector dans Applications. La préversion utilise une signature ad hoc, sans notarisation Apple ; elle peut demander une autorisation explicite dans les réglages de sécurité. Ne pas désactiver globalement les protections du système.
2. Cliquer **Préparer ce collecteur** : l’identité Ed25519 est créée localement et protégée par le coffre du système.
3. Dans la console Cyber-Skill, l’administrateur avec MFA crée une invitation dans **Organisation → Collecteurs locaux**. Reporter son identifiant et son code temporaire dans l’application.
4. Comparer l’empreinte affichée par l’application et celle de la console, puis approuver l’identité dans la console. Cliquer **Vérifier l’approbation** dans l’application.
5. Cliquer **Inventorier cet ordinateur**, confirmer l’autorisation locale, attendre la génération, puis **Examiner les données** et confirmer la transmission. Il est également possible de sélectionner des rapports JSON GLPI déjà exportés. Les originaux restent inchangés. Les rapports reçus suivent l’inspection et l’import natifs dans la console.
6. Si nécessaire, préparer les profils SNMPv3 authPriv en lecture seule. Leur nom correspond à la référence choisie dans le périmètre réseau de la console ; les mots de passe sont renseignés uniquement sur le collecteur. Leur enregistrement ne lance pas de scan. Définir le périmètre dans la console, récupérer le mandat dans l’application puis cliquer **Découvrir le réseau autorisé**. Examiner et transmettre les résultats.
7. Pour les tâches sans surveillance, ouvrir **Collecte planifiée** dans la console, choisir GLPI et/ou SNMP et décider séparément de la transmission automatique. Autoriser ensuite cette politique dans l’application locale. Le collecteur reprend après ouverture de session et récupération du coffre OS.
8. Dans la console, examiner les rapports GLPI avant import ; pour le réseau, utiliser **Inventaire réseau**, consulter l’historique et confirmer le rattachement aux actifs existants. Les voisins affichés dans la carte restent passifs.

Une coupure conserve le lot chiffré avec le même UUID, hash et numéro de séquence. Un nouvel examen est exigé après redémarrage pour la transmission manuelle ; seuls les lots créés sous la politique automatisée autorisée peuvent être repris sans examen supplémentaire. Un accusé perdu peut être retrouvé sans duplication. « Abandonner ce lot » solde un lot non reçu, ou récupère simplement son accusé s’il avait déjà été reçu : aucun rapport déjà présent dans la console n’est supprimé par cette commande.

## Protection et limites

- Interface locale isolée, sandbox, sans accès Node ; aucune page distante, iframe ou fenêtre externe chargée. Réseau interdit au rendu par CSP et par la session Electron. Seul le bouton d’ouverture de la console utilise le navigateur système, vers une adresse fixe.
- IPC limité à des opérations nommées ; origine, fenêtre et frame principale contrôlées. Aucun chemin de fichier, commande, URL d’API ou clé de plateforme transmis par le rendu.
- Sélection des fichiers par boîte de dialogue native. Lecture bornée, refus des liens, contrôle des fichiers ouverts ; au plus 50 rapports / 32 Mio, sans troncature des données. Filtre de secrets et parseur sans perte de grands nombres issus de la plateforme.
- Un seul enregistrement local atomique chiffré pour l’identité, le lot en attente et les profils. Aucune sauvegarde en clair ni repli si le coffre est indisponible. Les codes d’invitation ne sont pas persistés ; les champs de mots de passe sont effacés après la tentative.
- macOS : Keychain via l’API asynchrone safeStorage. Windows : DPAPI via cette API. Sur Linux, le client 45 utilise l’API synchrone avec contrôle explicite du fournisseur (`gnome_libsecret` ou KWallet), et refuse `basic_text` ; migrer ce contrôle avant Electron 46, qui retire l’API synchrone. Un gestionnaire de secrets déverrouillé est nécessaire.
- La protection dépend du compte OS. Windows DPAPI ne protège pas contre une autre application exécutée sous le même compte ; un système compromis n’entre pas dans cette frontière de confiance. Ne pas copier l’enregistrement chiffré entre systèmes ou comptes pour transférer une identité.
- La désinstallation conserve les données chiffrées pour permettre une réinstallation. Pour retirer définitivement un collecteur, révoquer son identité dans la console et supprimer ses profils locaux ; la purge du dossier protégé suit ensuite les procédures du poste.
- Les tâches sont exécutées sous le compte courant, sans élévation. La planification est enregistrée uniquement après accord local ; les découvertes respectent le mandat courant. Aucun appel IA, e-mail ou import automatique. Aucun secret SNMP envoyé au serveur. Aucun auto-update ou téléchargement de programme dicté par une politique distante.

La signature ad hoc macOS sert aux tests internes. Une identité de signature stable et la qualification de mise à jour sont nécessaires pour une diffusion publique régulière et une continuité fiable des droits Keychain.

### Intégrité macOS — correctif 0.4.3

Les paquets macOS 0.4.2 issus des pull requests n'ont pas de sceau de ressources valide : electron-builder ignore intentionnellement la signature dans ce contexte. Ils ne doivent pas être installés. Le message « endommagé » ne se corrige pas en désactivant Gatekeeper ou en supprimant la quarantaine.

Les installateurs macOS sont désormais construits uniquement par un lancement manuel du workflow ou un push sur la branche de correctif `collector/macos-integrity-*`. Les PR conservent les recettes natives, mais ne distribuent aucun installateur macOS. Aucun secret de signature n'est exposé aux PR. La version 0.4.3 signe les bundles ad hoc avec le runtime renforcé et les droits nécessaires à Electron ; les binaires SNMP déjà signés sont préservés pour respecter leurs empreintes épinglées.

Avant qualification, `mac-package-integrity.mjs` exige un sceau de ressources, une signature `codesign --verify --deep --strict`, le bon identifiant/version et les empreintes du moteur réseau. Il recommence sur l'application extraite du ZIP et sur celle du DMG monté en lecture seule, puis compare les binaires, l'ASAR et les sceaux. Un paquet absent, altéré ou sans signature valide bloque la qualification. Les régressions utilisent uniquement un bundle synthétique, sans exécuter son binaire ni interroger un équipement.

Ces contrôles prouvent l'intégrité du paquet, pas sa reconnaissance par Apple. La préversion reste sans Developer ID et sans notarisation ; aucun certificat n'est inventé, et aucune acceptation Gatekeeper automatique n'est fournie. Ne pas présenter ce correctif comme une distribution Apple notarifiée.

## Construction et qualification développeur

Le paquet possède son propre verrou npm. Il se construit sans installer les dépendances de l’application web :

```sh
npm ci --ignore-scripts --prefix tools/inventory-desktop
node tools/inventory-desktop/node_modules/electron/install.js
node scripts/inventory/build-desktop.mjs
npm test --prefix tools/inventory-desktop
node tools/inventory-desktop/node_modules/typescript/bin/tsc -p tools/inventory-desktop/tsconfig.json --noEmit
node scripts/inventory/build-desktop-qa.mjs
node tools/inventory-desktop/qa/check-native.mjs
node tools/inventory-desktop/node_modules/electron-builder/cli.js --projectDir tools/inventory-desktop --publish never
node scripts/inventory/verify-desktop-package.mjs
```

Ces commandes concernent le développeur et les runners CI ; elles ne sont pas le parcours de l’administrateur client.

Les composants/tokens, le logo approuvé, le filtre de rapports, le protocole et le SDK sont des instantanés ciblés du projet existant. Le manifeste `vendor/source-manifest.json` enregistre les empreintes et les quelques adaptations de chemins. `sync-desktop-ui.mjs` les régénère depuis le workspace de la plateforme **à jour et validé** ; il ne doit pas être lancé sur un ancien checkout pour écraser un instantané plus récent. Le contrôleur de recette copie le contrôleur réel avec seulement ses chemins d’import adaptés et une définition de type minimale. Il n’entre pas dans le paquet distribué.

Le workflow `inventory-desktop.yml` teste les PR ciblées sur Windows, macOS et Linux, puis fabrique les préversions. Il n’utilise aucun secret client ni serveur de production, ne publie pas de release et ne fusionne rien. La recette native vérifie le vrai coffre OS, le protocole signé sur fixtures, les grands compteurs, l’exclusion des secrets, les quatre langues/RTL, les deux largeurs, l’absence de réseau dans le rendu et la restauration chiffrée après redémarrage. Une plateforme qui ne passe pas ces contrôles n’obtient pas d’artefact qualifié.

`verify-desktop-package.mjs` contrôle le contenu ASAR, les empreintes des fichiers compilés, les licences et les fuses de production, puis génère les SHA-256 et le reçu de qualification. La recette et ses fichiers temporaires ne sont jamais embarqués. Les migrations serveur `20261126190000` et `20261126200000` prolongent le même schéma de collecte et les droits administrateur/MFA. Elles sont nécessaires pour la supervision 0.4.0.

Les outils de packaging utilisent une surcharge ciblée de minimatch 11.0.9 pour remplacer les versions 7–11.0.0 signalées par npm audit ; les anciennes API 3/5 restent inchangées. Les notices des dépendances effectivement incluses sont générées ; le texte MIT omis du paquet npm react-remove-scroll-bar est conservé depuis son dépôt officiel avec URL de commit et empreinte dans `licenses/supplemental.json`.

Sources : [sécurité Electron](https://www.electronjs.org/docs/latest/tutorial/security), [safeStorage et frontières de confiance](https://www.electronjs.org/docs/latest/api/safe-storage), [packaging electron-builder](https://www.electron.build/configuration/), [SNMP::Info du projet Netdisco](https://github.com/netdisco/snmp-info).

## Mandat réseau — préversion 0.2.0

Le bouton **Récupérer le mandat** demande le périmètre actuel par le protocole Ed25519 existant. La réponse est liée à l’identité, à l’empreinte de sa clé et au nonce signé de cette demande. La route ne consomme pas une séquence d’import et ne réserve aucun transfert. Une identité inactive, expirée ou une organisation fermée ne reçoit aucun périmètre ; PostgreSQL revérifie ces conditions après la vérification HTTP.

La validité est au plus de cinq minutes, bornée aussi par l’expiration de l’identité. Le mandat est conservé en mémoire uniquement, jamais restauré après redémarrage. Toute tentative de rafraîchissement invalide l’ancien mandat avant la requête. Une expiration, un retour en arrière d’horloge, une suspension avec divergence des horloges, un profil local absent, une désactivation ou une fenêtre horaire fermée empêchent l’autorisation locale des cibles. Une réponse lente n’allonge pas sa validité.

L’interface présente les réseaux, exclusions, horaires, cadence, référence du profil et nombre de cibles calculé sans DNS. Elle indique explicitement que **le moteur n’est pas activé**. Le mandat réseau n’exécute pas SNMP et ne met pas en place de service de planification. La collecte GLPI du poste est distincte : consentement local et identité active requis, sans utilisation du périmètre réseau. Il prépare le contrat d’autorisation à vérifier avant chaque future tâche ; une modification serveur n’annule pas magiquement une réponse déjà reçue, d’où le bail court et la récupération à renouveler avant exécution.

La route nécessite la migration additive `20261122144000_veille_collector_network_mandate.sql` et le contrôleur serveur correspondant. Une ancienne plateforme qui ne possède pas cette route échoue sans réutiliser un mandat en cache. L’association et l’import manuel restent compatibles avec le protocole précédent.


## Génération locale — 0.3.0

Le moteur est téléchargé directement depuis la [publication officielle GLPI 1.21](https://github.com/glpi-project/glpi-agent/releases/tag/1.21), avec SHA-256 compilé dans le client. Seuls GitHub et son hôte de fichiers de publication sont admis lors des redirections HTTPS. Aucun chemin, argument, programme ou URL fourni par le rendu ou la console n’est exécuté. Les archives sont bornées à 64 Mio et revérifiées à chaque utilisation ; chaque exécution part d’une extraction privée neuve. Les paquets supportés sont Windows x64 portable, macOS Apple Silicon PKG extrait sans installation, Linux x86_64 AppImage extrait sans FUSE.

Le programme auxiliaire `src/glpi-runner.pl` est dérivé du [script autonome officiel](https://github.com/glpi-project/glpi-agent/blob/1.21/bin/glpi-inventory), sous GPL-2.0-or-later (source lisible et licence incluses dans le paquet). Il utilise une configuration vide, une cible stdout JSON, aucun scan des répertoires personnels ou profils, aucun identifiant de base de données, et un identifiant stable `cyber-skill-<UUID du collecteur>`. Ne pas cloner une identité de collecteur entre postes. Les informations indisponibles sans élévation restent inconnues ; aucun droit supplémentaire n’est demandé.

L’identité doit être approuvée dans la console par l’administrateur avec MFA. Le statut signé est revérifié avant, toutes les 30 secondes pendant, et après la collecte. Une révocation, une expiration, une indisponibilité ou une annulation empêche la préparation du lot. L’autorisation locale s’ajoute à cette approbation. Aucun nouveau rôle, permission, schéma SQL ou compte n’est ajouté.

Les processus démarrent sans shell et sans variables d’injection héritées. Le délai d’un processus est borné à trois minutes ; stdout est borné à 32 Mio et stderr est drainé sans être journalisé, avec une limite de volume. Annuler arrête l’arbre de processus. Les fichiers temporaires privés sont supprimés à la fin ; un répertoire interrompu est nettoyé à la prochaine collecte. Les octets du rapport transitent en mémoire, sont filtrés puis préparés dans le coffre chiffré existant. Une limite refuse le résultat entier. Le filtrage ne garantit pas l’identification d’un secret placé dans un champ inconnu : l’examen humain avant envoi reste obligatoire.

La qualification réelle de génération est réservée à des runners GitHub jetables explicitement désignés. Elle vérifie le moteur épinglé, un rapport matériel/OS/logiciels, son identifiant stable, le passage par le filtre, l’obligation d’examen et sa transmission signée vers le contrôleur sur fixtures, sans requête client ni import réel. Aucun inventaire de la machine du développeur n’est lancé par cette recette locale. Le test `--version-only` vérifie uniquement le chargement du moteur.


## Supervision et découverte — client 0.4.0

Le client intègre désormais un ordonnanceur GLPI/SNMP, lié à une politique de l’organisation et à un accord local. Il reste suspendu par défaut. Le lancement automatique est enregistré dans la session de l’utilisateur (LaunchAgent macOS, ouverture de session Windows, autostart Linux/DEB). Le coffre système doit être accessible après connexion ; il ne s’agit pas d’un service privilégié avant ouverture de session. Quitter arrête les tâches ; une fermeture de fenêtre conserve le collecteur dans la barre système si l’automatisation est autorisée.

Les mandats sont récupérés par requêtes signées ; ils ne constituent pas un cache d’autorisation hors ligne. Un changement de politique ou de périmètre exige un nouvel accord local. Les lots manuels ne sont jamais envoyés par l’ordonnanceur. La transmission automatique est un choix distinct de l’administrateur. L’application des rapports reste soumise au rapprochement et aux droits existants de la console.

Le moteur SNMP::Info / Net-SNMP est distribué avec ses dépendances vérifiées, MIB et archives de sources. Les identifiants SNMPv3 authPriv sont lus depuis l’enregistrement local chiffré puis transmis au processus par stdin, sans fichier d’identifiants ni argument de commande. Les IPv4 RFC1918 et IPv6 ULA du périmètre sont interrogées séquentiellement, à débit borné ; les voisins observés ne sont pas suivis. Les processus sont bornés en durée, mémoire et taille de sortie. Sous macOS, la mémoire résidente est supervisée toutes les 100 ms ; cette surveillance ne constitue pas une limite instantanée du noyau.

La construction du runtime est distincte de celle de l’interface. `inventory-network-runtime.yml` est déclenché manuellement pour reconstruire les sources épinglées ; `restore-snmp-runtime.py` vérifie ensuite l’archive native et les empreintes de tous ses fichiers. Les métadonnées d’installation CPAN et les fichiers de gestion du dépôt amont omis par le transport des artefacts sont explicitement recensés et exclus du manifeste de distribution ; aucune bibliothèque ou MIB manquante n’est ignorée. Les artefacts de préversion ont une rétention limitée : renouveler les identifiants/empreintes du runtime lors d’une reconstruction ou de leur expiration. Cela ne concerne pas les installateurs déjà publiés, dont le moteur est embarqué.

La recette SNMP utilise uniquement un agent synthétique, lié à l’adresse propre d’un runner jetable : SHA-256/AES, refus du périmètre public, identifiants erronés, compteur 64 bits, déplacement du runtime et transmission signée vers un contrôleur de fixture. Ces fichiers de recette et leurs dépendances Python ne sont jamais distribués. Les migrations serveur de supervision sont nécessaires à ce lot ; elles prolongent la même base Supabase.

**Publication vérifiée le 27 novembre 2026** : Actions `45960281712`, 27 contrôles natifs par plateforme ; installateurs proposés dans la console en production. Preuves de livraison : `.codex/artifacts/cyber-skill/collector-network/`. GLPI inventorie l’ordinateur où il s’exécute ; l’inventaire logiciel des autres postes exige leur propre agent autorisé. SNMP ne déduit pas leurs logiciels installés.

## Reprise fiable — client 0.4.1

Une découverte partiellement échouée conserve la cadence autorisée (le maximum des intervalles de planification et de découverte), même après redémarrage. Une perte d’accusé provoque la retransmission du même lot signé ; elle ne déclenche pas une nouvelle exploration immédiate. Le dernier succès ne progresse que pour un cycle terminé.

Réautoriser la même politique pour réparer le lancement de session après une mise à jour conserve le cycle, le lot et sa prochaine échéance. Une pause reste effective après redémarrage. Une politique ou un périmètre modifié exige toujours un nouvel accord local. Le lancement de session ne se réactive pas à chaque ouverture de l’application.

Les livraisons restent en préversion, sans certificat Windows ni notarisation Apple. La chaîne Windows produit automatiquement des fragments de transfert avec empreintes, reconstruits et vérifiés avant publication du seul installateur complet.

## Réassociation après révocation — client 0.4.2

« Vérifier l’approbation » affiche désormais un état de chargement, une confirmation et la date du contrôle. Une identité révoquée ou expirée propose « Créer une nouvelle association ». Le dialogue natif demande confirmation ; le serveur est interrogé à nouveau et une identité encore active ou en attente est refusée. Une nouvelle paire de clés est créée et une nouvelle invitation puis l’approbation MFA de sa nouvelle empreinte restent nécessaires. L’ancienne identité reste révoquée ; aucun changement de permission serveur.

Les profils SNMP restent chiffrés localement. La planification, les consentements et la progression réseau sont réinitialisés. Un lot en attente reste chiffré dans une copie isolée, accessible à l’export JSON par un sélecteur de dossier natif, sans retransmission automatique. L’export crée un sous-dossier privé et conserve les valeurs numériques exactes ; il ne contient aucune clé privée de collecteur. La suppression de cette copie exige une confirmation distincte. Une seconde copie n’écrase jamais une première copie non supprimée. Les JSON GLPI exportés peuvent être sélectionnés manuellement pour un nouvel examen ; une observation réseau exige une nouvelle découverte et son périmètre courant.

### Inventaire distant — version 0.5.0

Publié le 1er décembre 2026 dans **Organisation → Collecteurs locaux**. Les paquets Windows/Linux sont qualifiés dans Actions `46731487208` ; le paquet Mac est qualifié localement après autorisation explicite, avec suppression du rapport réel après contrôle et sans envoi au SaaS. Les paquets Mac restent signés ad hoc, sans Developer ID ni notarisation. La mise à jour du collecteur installé est manuelle.

La console permet à l’administrateur MFA de définir des ordinateurs explicites pour un collecteur approuvé : IP privée, protocole, port, nom TLS éventuel et nom de profil local. Les noms DNS ne sont pas résolus pour choisir une cible ; aucun sous-réseau ni voisin ARP n’est suivi. Les identifiants restent dans le stockage local chiffré par le système d’exploitation. La base Supabase existante reçoit les rapports GLPI via son circuit signé, nettoyé, puis examiné avant import.

Dans **Organisation → Collecteurs locaux → Collecteurs**, choisir **Configurer les postes distants**, ajouter les postes et enregistrer le périmètre avec sa confirmation. Dans le collecteur 0.5.0, ouvrir **Inventaire distant des ordinateurs → Profils distants sur cet appareil**, enregistrer le profil correspondant, puis **Actualiser l’autorisation distante** et **Inventorier les postes autorisés**. Les rapports apparaissent dans la carte des rapports : examiner les données, autoriser la transmission, puis consulter le lot dans la boîte de réception de la console et préparer/confirmer l’import. Un ancien lot local doit être traité avant toute nouvelle collecte ; il n’est jamais supprimé par une mise à jour de périmètre.

Prérequis à faire valider par l’administrateur du parc :

- Windows : WinRM **HTTPS**, généralement port 5986, certificat dont la chaîne et le nom sont vérifiables, et authentification **Basic sur HTTPS déjà autorisée**. GLPI 1.21 utilise cette authentification ; cette version n’implémente pas Kerberos/NTLM/CredSSP. Cyber-Skill n’active aucun service ni authentification et ne modifie aucune règle de pare-feu. Ne pas activer l’authentification Basic sur HTTP ni `AllowUnencrypted` pour ce collecteur.
- Linux/macOS : service SSH et compte disposant des droits de lecture requis. Le profil contient la **clé publique du serveur**, obtenue auprès de l’administrateur par un canal de confiance, jamais une clé privée. Seule l’authentification par mot de passe est prise en charge dans cette version, sans recherche de clés locales, sans agent SSH ni lecture de la configuration personnelle. Clés RSA d’au moins 2048 bits, Ed25519 ou courbes EC autorisées ; pas de signature hôte SHA-1.

Le moteur GLPI reste celui de l’archive amont 1.21 vérifiée par SHA-256. Le paquet macOS ne fournit pas Net::SSH2 : le transport SSH est donc intégré en JavaScript avec `ssh2` 1.17.0 (MIT). Les commandes de collecte du moteur passent par un canal éphémère sur boucle locale, protégé par un secret aléatoire, borné et fermé après la collecte. Aucun mot de passe SSH ne transite dans ce canal. Les secrets Windows arrivent au moteur par son entrée standard, jamais dans les arguments, variables d’environnement, fichiers ou journaux. Les certificats et clés **publics** peuvent être matérialisés dans l’espace de travail privé, supprimé après exécution.

L’enregistrement distant GLPI qui écrit un identifiant sur le poste est remplacé par un identifiant du couple collecteur/cible. Le chargement de ruches utilisateurs Windows et la collecte des licences sont désactivés. Les autres champs techniques/utilisateurs disponibles sont conservés, y compris les extensions inconnues et nombres exacts ; les secrets sont masqués localement et à nouveau par le serveur. Les données réellement accessibles dépendent des droits du compte. Une liste de logiciels absente est signalée « Information non rapportée » et ne signifie pas qu’aucun logiciel n’est installé.

Cette première version distante est déclenchée par un bouton et une confirmation locale. La planification existante de l’inventaire de l’ordinateur local et du réseau SNMP reste distincte : elle ne lance pas d’inventaire des ordinateurs distants. Chaque cible est contrôlée avant/après collecte et périodiquement pendant celle-ci contre un mandat serveur de cinq minutes. Révocation, changement de périmètre, expiration, hors-créneau ou annulation interrompent l’opération. Un premier refus d’authentification arrête également le parcours : le profil reste bloqué après redémarrage et changement de périmètre, jusqu’à sa correction locale, afin de ne pas répéter un mauvais mot de passe sur plusieurs postes.

Qualification : `qa/remote-qualification.mjs` lance le véritable adaptateur GLPI contre des serveurs SSH et WinRM **simulés sur boucle locale** : nom et logiciels SSH, identité/modèle Windows, mauvaise clé avant authentification, certificat incorrect avant authentification et refus de redirection. Cela ne remplace pas une recette sur un poste Windows ou Mac réel du client, qui nécessite une cible autorisée et un profil renseigné localement.

Sources : [GLPI Remote Inventory 1.21](https://glpi-agent.readthedocs.io/en/1.21/tasks/remote-inventory.html), [moteur GLPI 1.21](https://github.com/glpi-project/glpi-agent/tree/1.21), [ssh2](https://github.com/mscdex/ssh2).

### Planification distante — préparation 0.6.0

La politique de collecte planifiée peut sélectionner les ordinateurs distants en plus de GLPI local et SNMP. Cette option exige un collecteur 0.6.0 ou ultérieur ; le champ optionnel est omis lorsqu’elle est désactivée, afin de conserver les politiques comprises par les versions précédentes. Les périmètres et profils distants existants sont réutilisés. Une nouvelle confirmation native présente les cibles exactes, le protocole, le port, le profil, le nom TLS, les créneaux et le choix de transmission. Aucun service, accès ou mot de passe n’est configuré à distance.

Chaque cycle respecte les fenêtres d’autorisation et la plus lente des cadences sélectionnées. Il reprend les lots après redémarrage et récupère un accusé perdu avant toute nouvelle collecte. Un lot manuel n’est jamais transmis automatiquement. Une collecte partielle ne fait pas avancer le dernier succès ; ses nouveaux essais respectent la cadence autorisée. Un premier refus d’authentification interrompt le parcours et suspend la planification ; le profil bloqué doit être corrigé, puis la politique autorisée de nouveau localement. Les rapports réussis restent à examiner, sans suppression ni envoi après ce refus. Une modification du périmètre ou d’un profil local suspend aussi le consentement.

La transmission automatique reste un choix explicite de l’administrateur confirmé sur le poste. Sinon, les rapports attendent l’examen et la transmission manuelle. L’import dans l’inventaire SI reste validé dans la console. Ce lot est en qualification ; la publication 0.5.0 existante reste manuelle pour les postes distants.
