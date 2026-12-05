# Neuigkeiten

## Version 26.12.1 – 05.12.2026

### Neu

- Der Admin kann ein Konto löschen, mit denselben Folgen wie „Account löschen“ des Spielers. Er gibt einen Grund an, und der Spieler erhält eine Mail mit dem Grund.
- Eine Aktion ohne Antwort des Servers wartet höchstens 15 Sekunden und wird dann bis zu dreimal erneut gesendet, ohne doppelt zu laufen. „Wird gesendet …“ und „Wird erneut gesendet … (Versuch n von 3)“ zeigen den Stand, der Knopf bleibt gesperrt. Am Ende steht „Keine Antwort vom Server.“
- Gemeinsamer Internetanschluss: In den Optionen kannst du melden, dass du einen Anschluss mit einem anderen Spieler teilst. „Fair spielen“ erklärt, dass ein Konto einer Person gehört.
- Der Betreiber kann die Spielzeit anhalten und später fortsetzen. Solange sie steht, laufen Produktion und Flüge nicht weiter, Aktionen sind weiter möglich; nach dem Fortsetzen geht es nahtlos weiter, niemand verliert Zeit.

### Geändert

- Anmeldung sicherer: Nach zehn falschen Codes ist die Anmeldung mit Code 15 Minuten gesperrt, du bekommst eine E-Mail. Ohne „Angemeldet bleiben“ endet die Sitzung nach 12 Stunden. Einen Passkey entfernst du nur mit deinem Passwort.
- Ob ein Bau, eine Forschung oder ein Auftrag bezahlbar ist, zählt jetzt nur ganze Rohstoffe, so wie die Rohstoffleiste sie anzeigt.
- Wird ein Konto gelöscht, steht in den Servernachrichten statt seines Namens „Gelöschter Spieler“.
- Links in Gildenprofilen öffnen sich in einem neuen Tab und sind mit „↗“ gekennzeichnet. Sie geben dem Ziel keinen Hinweis auf das Spiel.
- Treffen Flottenereignisse in derselben Sekunde zusammen, gilt eine feste Reihenfolge: zuerst Rückkehr, dann Ende des Haltens, dann Ankunft; bei Gleichstand die früher gestartete Flotte. Ein geplanter Start eines Angriffsverbands folgt danach.
- Die Highscore und die Liste „Freunde“ zeigen bei jedem Spieler den in „Hilfe & Optionen“ gewählten Hauptplaneten und verlinken sein System auf der Sternenkarte.
- Die geplanten Highscore-Aktualisierungen beginnen um 00:05 UTC. Bei drei Durchgängen pro Tag folgen weitere um 08:05 und 16:05 UTC.
- Ein zu langer Spieler- oder Planetenname wird jetzt mit einem Hinweis abgelehnt, statt still gekürzt zu werden. Auch beim Umbenennen nennt das Spiel den Grund, wenn ein Name nicht passt.
- Ist eine neue Version des Spiels da, lädt die Seite von selbst neu, auch wenn ein Teil wie die Stufenübersicht oder das Lexicanum nicht mehr lädt; Formulare und Entwürfe bleiben erhalten. Klappt das nicht, erscheint „Eine neue Version ist da.“ mit dem Knopf „Jetzt neu laden“.
- Gilden, Erfolge und Tagesbelohnung schaltet der Admin jetzt während der Runde an und aus; abgeschaltet bleiben Gilden, Fortschritt und Serie erhalten.
- Das Spiel startet bei jedem weiteren Besuch schneller, weil seine Dateien im Browser bleiben, bis es eine neue Version gibt.
- Die Liste „Voraussetzungen“ zeigt ein forschendes Scholarium jetzt wie die Gebäudeliste als „Scholarium forscht gerade“.
- Tagesbelohnung: Der Tag wechselt um 00:05 UTC. Die mittlere Stundenproduktion wird dann für den ganzen Tag festgelegt, ohne die schwächsten 10 % der Spieler nach Punkten; die Belohnung hängt nicht mehr vom Zeitpunkt des Abholens ab.

### Behoben

- Expedition: Neben der Haltezeit steht jetzt, wie viele Stunden höchstens möglich sind. Eine längere Haltezeit schickt das Flottenformular nicht mehr ab, sondern meldet gleich, wie lang sie höchstens sein darf.
- Ein Gildenname, der sich von dem einer anderen Gilde nur durch Groß- und Kleinschreibung mit Umlauten, Vollbreite-Buchstaben oder Ligaturen unterscheidet, ist vergeben.
- Lexicanum: Solange die Seitenleiste offen ist, schließt sich die Planetenauswahl nicht mehr von selbst, und die Eingabefelder der Liste behalten den Fokus. Die Seitenleiste nimmt den Fokus nur noch, wenn ein anderer Artikel geöffnet wird.
- Lexicanum: Lädt die Seite nicht, bleibt „Lade …“ nicht mehr ewig stehen. Stattdessen erscheint „Das Lexicanum konnte nicht geladen werden.“ mit dem Knopf „Erneut versuchen“, der die Seite neu lädt; was du in Formulare geschrieben hast, bleibt erhalten.
- Spielernamen enthalten keine unsichtbaren Zeichen und keine Zeichen mehr, die die Schreibrichtung umkehren. Ein Name, der sich von einem vergebenen nur durch Groß- und Kleinschreibung, Vollbreite-Buchstaben oder unsichtbare Zeichen unterscheidet, ist vergeben.
- Sternenkarte: Das Trümmerfeld-Symbol lässt sich auf dem Handy antippen und zeigt dann seinen Inhalt in einem kleinen Fenster. Ein zweiter Tipp oder ein Tipp daneben schließt es.
- Ist das Timing für Verbandsangriffe ausgeschaltet, verschwindet das Datumsfeld. Die Anführerflotte startet mit der ausgewählten Geschwindigkeit. Ihre Flugzeit bestimmt die Ankunft des Verbands.
- Für „Wache stellen“ beträgt die kürzeste wählbare Haltezeit jetzt zwei Stunden.

## Version 26.12.0 – 04.12.2026

### Behoben

- Sicherheitsupdate: eine bekannte Lücke in einer verwendeten Komponente ist geschlossen.

## Version 26.11.32 – 29.11.2026

### Neu

- Admin: Die Voreinstellung „Standard“ setzt die Einstellungen in „Neue Runde“ und unter „Universum“ mit einem Klick auf die Standardwerte; erst „Speichern“ unten übernimmt sie.
- Admin: „Automatisierung prüfen“ hat jetzt Stufen: „Prüfen“ und „Prüfen“ mit leichter oder starker Bremse, die die Aktionen eines Spielers verlangsamt. Die Werte der Bremsen und die „Nachricht bei Bremse“ stehen im neuen Reiter „Automatisierung“.
- Chatfenster: Unten rechts öffnet „Chat“ ein Fenster mit Gilden-Chat und privaten Nachrichten, je mit der Zahl der ungelesenen; die Spielleitung schaltet es pro Runde. Auf dem Telefon gibt es kein Fenster. Der Gilden-Chat ist jetzt auch ein Reiter unter „Nachrichten“.
- Die Spielleitung kann pro Runde eine Nachtruhe mit Beginn und Ende einschalten. Maßgeblich ist die Ankunftszeit in Berlin. Friedliche Flüge und bereits gestartete Angriffe laufen weiter.

### Geändert

- Gilden: Die Gildenübersicht und das Feld „Punkte“ einer Gilde nennen jetzt den „Stand“ der Punkte, wie die Highscore. Die Gildenpunkte ändern sich nur bei den Aktualisierungen der Highscore.
- Verbandsangriff: Admins können das Timing pro Runde ein- und ausschalten. Mit Timing kann der Anführer eine spätere Ankunft wählen und seine Flotte automatisch starten lassen. Ohne Timing müssen neue Verbände sofort starten.

### Behoben

- Highscore: Ein Neustart des Servers, etwa bei einem Update, berechnet die Highscore nicht mehr außer der Reihe neu. Rangliste und „Stand“ bleiben bis zur nächsten planmäßigen Aktualisierung.

## Version 26.11.31 – 28.11.2026

### Neu

- Admin: Neben jeder Einstellung öffnet ein „?“ eine Erklärung, was eine Änderung bewirkt, wo es passt mit einer Tabelle der Werte, die daraus folgen, und lässt eigene Werte vorab durchrechnen.

### Geändert

- Verbandsangriff: Der Anführer plant ihn im Flottenauftrag mit eigenem Sturmangriff und fester Ankunftszeit und lädt dann ein. Wer beitritt, startet sofort; das Spiel wählt das Tempo zwischen 10 % und 100 % so, dass alle pünktlich sind. Der Admin kann den Verbandsangriff pro Runde abschalten.
- Wachen: Wird eine Wache im Kampf vernichtet, geht ihre Ladung an den Planeten des Gastgebers, bei Verlusten der Teil, der nicht mehr in die übrigen Schiffe passt. Dort gehört sie zum Vorrat und lässt sich wie jeder Vorrat plündern.

### Behoben

- Optionen: Die Häkchen „Keine Wachen annehmen“ und die der Push-Benachrichtigungen springen beim Speichern nicht mehr kurz zurück und zeigen nach einem Fehler wieder den gespeicherten Wert.

## Version 26.11.30 – 28.11.2026

### Geändert

- Ist der Marktplatz abgeschaltet, lässt sich der Handelsposten nicht mehr bauen und fehlt im Lexicanum. Gebaute Stufen bleiben erhalten, zählen für die Punkte und lassen sich zurückbauen. Ist der Marktplatz wieder offen, ist der Handelsposten mit allen Stufen zurück.
- Wie hoch die Chance auf einen Mond nach einem Kampf höchstens ist und wie viele Rohstoffe im Trümmerfeld 1 % ergeben, stellt jetzt der Admin ein (bisher fest 20 % und 100.000). Das Lexicanum erklärt außerdem, dass sich ein Mond nicht selbst erzeugen lässt.
- Wache stellen lässt sich pro Runde abschalten. Fremde Wachen kannst du wegschicken oder ablehnen; nicht mehr erlaubte kehren von selbst um. Hält bei einem schwachen Spieler die Wache eines anderen, dürfen Dritte ihn dort trotz Noobschutz angreifen und erkunden. Ladung einer Wache ist keine Beute.

### Behoben

- Ein Knopf bleibt gesperrt, bis der Server geantwortet hat. Ein schneller Doppelklick, etwa auf „Abholen“, zeigt keine Fehlermeldung mehr. Dasselbe gilt jetzt für Formulare: Ein Doppelklick schickt sie nur einmal ab. Ein Umbau der Verbindung zwischen Browser und Server ist in Vorbereitung.

## Version 26.11.29 – 27.11.2026

### Neu

- Unter „Optionen“ kannst du eine Authenticator-App einrichten; dann kommt der Code aus der App statt per E-Mail.
- Der Admin kann die Highscore auf die Gesamtwertung beschränken oder ganz ausschalten.

### Geändert

- Nach der Anmeldung mit Passwort erscheint das Feld für den Code aus der E-Mail sofort; die E-Mail enthält jetzt auch einen Link, der die Anmeldung in diesem Browser abschließt. Nach 30 Sekunden kannst du einen neuen Code anfordern.
- „alles“ beim Flottenstart lädt jetzt, was beim Start wirklich im Lager ist, statt abzulehnen, wenn sich das Lager inzwischen geändert hat. Das gilt für das zuletzt gedrückte „alles“.
- Punkte und Highscore werden jetzt standardmäßig dreimal am Tag berechnet statt bei jedem Aufruf; die Highscore zeigt neben der Tabelle, wann zuletzt („Stand“). Wie oft, stellt der Admin ein.
- Die Highscore zeigt neben Gesamt nur noch Wirtschaft und Militär. Ob dort nach Anzahl oder nach verbauten Rohstoffen gezählt wird, stellt der Admin ein.

### Behoben

- Ein Tausch auf dem Marktplatz gilt jetzt nur noch zu dem Kurs, den du gesehen hast: Ist er inzwischen schlechter, wird nicht getauscht und das Formular zeigt den neuen Kurs.
- Das „(n)“ für den Noob-Schutz in der Sternenkarte stimmt jetzt mit dem Schutz bei Angriffen überein. Es erscheint, sobald die Angaben für das angezeigte System geladen sind.

## Version 26.11.28 – 25.11.2026

### Geändert

- Was in einer Runde abgeschaltet ist, etwa der Marktplatz, verschwindet jetzt ganz aus Menü und Lexicanum, statt als geschlossen angezeigt zu werden.
- Admin: Die Sperre nach einem Wechsel des Hauptplaneten lässt sich jetzt auch während der Runde im Tab „Universum“ ändern. Sie gilt für spätere Wechsel; eine laufende Sperre behält ihr Ende.
- Neue Nachrichten und Antworten schreibst du jetzt in einem eigenen Fenster mit großem Textfeld; Enter macht eine neue Zeile, Strg+Enter sendet. Ein angefangener Text bleibt bis zum Neuladen erhalten.
- „Optionen“ zeigt jetzt auch am Computer oben die Bereiche „Spiel“, „Runde“, „Konto“, „Gerät“ und „Weiteres“ und darunter nur die Kästen des gewählten Bereichs, wie auf dem Handy.
- Beim Scrollen am Computer bleiben die Planetenauswahl, der Kommandant und „Logout“ oben sichtbar; nur das Logo verschwindet.

### Behoben

- Übersicht: Die Karten „Achtung“ und „Bereit“ zeigen auch dann alles, wenn zwei Angriffe desselben Spielers vom selben Ort kommen oder ein Planet so heißt wie sein Mond.

## Version 26.11.27 – 25.11.2026

### Behoben

- Sicherheitsupdate: eine bekannte Lücke in einer verwendeten Komponente ist geschlossen.

## Version 26.11.25 – 22.11.2026

### Neu

- Regeln: Das Spiel darf nicht von einer KI oder einem Programm bedient werden; die Spielleitung kann das prüfen.

### Geändert

- Admin: Die Einstellungen in „Neue Runde“ und im Tab „Universum“ stehen unter Überschriften nach Funktion, in Gruppen zum Auf- und Zuklappen; ein Wert mit Fehler klappt seine Gruppe auf.
- Marktplatz: Die Spielleitung kann die Preiserholung einer Runde auf 0 Stunden setzen; dann erholen sich die Preise in dieser Runde nicht.

### Behoben

- Flotte, Marktplatz, Freunde, Achievements, Gilden und Admin: Wer einen Wert markiert und überschreibt, bekommt genau das Getippte, auch wenn sich die Seite gerade aktualisiert.
- Optionen: Die Seite springt beim Scrollen und beim Umschalten der Benachrichtigungen nicht mehr hin und her, ein Tippen trifft den gewählten Schalter.
- Flotte: Die Seite lädt wieder, wenn ein letztes Ziel zugleich der Hauptplanet eines Freundes oder Gildenmitglieds ist; die Schnellwahl nennt jeden Ort nur einmal.
- Sternenkarte: Wer Galaxie oder System markiert und überschreibt, bekommt genau die getippte Zahl, auch wenn sich die Seite gerade aktualisiert.

## Version 26.11.24 – 21.11.2026

### Neu

- Persönliche Nachrichten: Schreibe anderen Spielern unter „Nachrichten“ im Posteingang, antworte, blockiere Spieler oder erlaube nur Freunden, dir zu schreiben. Unangemessene Nachrichten kannst du der Spielleitung melden. Im Urlaubsmodus kannst du Nachrichten lesen und beantworten.
- Runden-Rewind: Für Runden mit vollständiger Aufzeichnung erzählt er mehr: Wirtschaft, Schwerpunkt, größter Verlust, Rückkehr und Endzeit. Runden ohne diese Aufzeichnung behalten den kurzen Rewind.

### Geändert

- Meine Aktivität & Spielzeit: Die Spielaktionen pro Tag zählen nur noch, was du veränderst und was du selbst anklickst, etwa einen Phalanx-Scan; was eine Seite von selbst lädt, zählt nicht mehr.

### Behoben

- Korrektur zu 26.11.23: Anders als angekündigt kehrte der gesendete Text bei „Problem melden“ nach wenigen Sekunden in das Feld „Was ist passiert?“ zurück. Jetzt bleibt das Feld nach dem Absenden leer.

## Version 26.11.23 – 21.11.2026

### Neu

- Spielaktionen sind auf 120 pro Minute begrenzt. Wer mehr schickt, sieht „Zu viele Aktionen in kurzer Zeit. Bitte warte einen Moment.“ und kann gleich danach weiterspielen.
- Sternenkarte: Planeten zeigen „Aktiv“ oder „Aktivität vor x Minuten“, Spieler „Inaktiv“ und „Lange inaktiv“. Die Grenzen stellt der Admin in „Neue Runde“ und im Tab „Universum“ ein: „Aktivität ohne Minutenangabe“, „Aktivität mit Minutenangabe bis“, „Inaktiv ab“, „Lange inaktiv ab“.
- Endzeit: Zum Rundenende kann der Admin einmal die Gabe des Gottkaisers senden, Flugzeit wählbar (Standard unter „Universum“). Jeder erhält eine Verlegung zum Heimatplaneten mit je 42 flugfähigen Schiffen jeder Art und je 1.000.000 Rohstoffen; bei Ankunft ist alles außer reinen Mondgebäuden frei.
- Expeditionen: Mit der Forschung Kreuzzugs-Kartografie schickst du Flotten zur Expeditionsposition am Rand jedes Systems und wählst die Haltezeit. Dort warten Funde und Gefahren; Trümmerfelder dort bergen Bergungsbarken. Der Admin legt Plätze, Haltezeit und Tempo pro Runde fest.
- Flotte: Unter jedem Ladungsfeld lädt „alles“ nur diesen Rohstoff, so viel in den noch freien Laderaum passt. „alles (gleichmäßig)“ verteilt den Laderaum gleichmäßig auf Adamant, Psikristall und Promethium; was ein Rohstoff nicht füllt, bekommen die anderen.
- Flotte: Die Liste „Auftrag“ zeigt nur Aufträge, die zum Ziel passen – auf einem fremden Planeten keine Landnahme, auf einem leeren Feld keinen Angriff. Die „Schnellwahl“ trägt eigene Planeten und Monde, Freunde, Gildenmitglieder und die letzten Angriffsziele als Ziel ein.
- Fremde Flotten: Was du von einer anrückenden Flotte siehst, hängt von deiner Auspex-Lehre ab: ab Stufe 2 die Schiffe insgesamt, ab 4 die Schiffstypen, ab 8 die Anzahl je Typ. Der Admin stellt die Stufen je Runde ein („Fremde Flotten: … ab Auspex-Lehre“).
- Freunde: Unter „Freunde“ fragst du einen Spieler nach seinem Namen an. Nimmt er an, seid ihr befreundet und seht euch mit Gilde, Heimatplanet und ob ihr online seid. Anfragen kannst du annehmen, ablehnen oder zurückziehen.
- Gilden-Chat: Jede Gilde hat einen eigenen Chat. Wer ihn lesen, darin schreiben oder Nachrichten löschen darf, legt die Leitung über die Ränge fest. Der Chat meldet Beitritte, Austritte, neue Ränge und Angriffe auf Mitglieder. Jede neue Runde leert ihn. Die Spielleitung kann Gilden-Chats lesen.
- Der Admin legt beim Start einer neuen Runde fest, ob es in ihr Gilden mit Chat gibt. In einer Runde ohne Gilden fehlt der Menüpunkt „Gilden“, und alle bisherigen Gilden sind mit dem Rundenstart aufgelöst.
- Gildenränge: Die Gildenleitung legt Ränge an (Name höchstens 24 Zeichen), ordnet sie und gibt ihnen Rechte, etwa Bewerbungen annehmen oder Mitglieder entfernen. Neue Mitglieder bekommen den Standardrang. Ränge sieht nur die eigene Gilde. Die Leitung kann die Gilde auch mit Mitgliedern auflösen.
- Hauptplanet: In den Optionen wählst du einen deiner Planeten als Hauptplaneten. „zum Heimatsystem“ auf der Sternenkarte führt dorthin, ohne Auswahl zeigt das Spiel ihn. Nach einem Wechsel ist die Wahl gesperrt; die Dauer (1 bis 30 Tage, Standard 7) legt der Admin pro Runde fest.
- Highscore nach Kategorien: Über der Tabelle wählst du Gesamt, Gebäude, Forschung, Flotte oder Verteidigung, jede mit eigener Rangliste. In der Flotte zählt jedes Schiff einen Punkt, in der Forschung jede Stufe.
- Kolonie aufgeben: Per Passwort gibst du eine Kolonie samt allem darauf und Mond auf, nicht den Hauptplaneten und nicht bei Flügen, Forschung oder Aufträgen dort. Die Position bleibt standardmäßig 24 Stunden gesperrt; die Dauer ändert der Admin unter „Sperre einer aufgegebenen Position (Stunden)“.
- Schiffsschmiede und Verteidigung: Auch die klassischen Schiffe und Verteidigungsanlagen, vom Frachtläufer bis zum Massebeschleuniger, zeigen jetzt eine kurze Beschreibung unter ihrem Namen.
- Lexicanum: ein Artikel zu jedem Eintrag und jeder Mission, dazu Regelseiten mit den Werten dieser Runde, häufige Fragen, Anleitungen für den Einstieg und „Deine nächsten Ziele“ aus deinem Stand. Das (?) öffnet den Artikel am Rechner in der Seitenleiste. „Hilfe & Optionen“ heißt jetzt „Optionen“.
- Marktplatz: Mit dem neuen Handelsposten tauschst du Adamant, Psikristall und Promethium. Kurse, Gebühr und Tageslimit legt der Admin pro Runde fest, höhere Stufen senken die Gebühr, Preise verschieben sich mit jedem Tausch. Über dem Tageslimit wird nur der Rest getauscht.
- Mondbruch: Du startest ihn direkt auf der Sternenkarte beim fremden Mond; nötig ist ein Weltenbrecher. Nach einem Sieg kann der Mond samt Inhalt zerbrechen; die Weltenbrecher können vom eigenen Schuss zerrissen werden. Flotten zum Mond landen dann auf seinem Planeten.
- Monde: Aus einem großen Trümmerfeld kann nach einer Schlacht ein Mond entstehen, ohne Produktion. Die Mondzitadelle schafft dort Felder, die Auspex-Phalanx erfasst gegen Promethium die Flüge fremder Planeten in Reichweite. Der Admin kann im Spielerdatensatz einen Mond anlegen.
- Planeten haben einen Durchmesser und begrenzte Felder: Jede Gebäudestufe belegt ein Feld, der Heimatplanet hat 163. Die neue Weltenschmiede schafft fünf Felder pro Stufe. Bestehende Planeten bleiben bis zur nächsten Runde unbegrenzt.
- Planetengrenze: Neue Runden starten mit 6 Planeten je Spieler (+2 je Forschungsstufe), laufende bleiben unbegrenzt. Der Admin stellt es pro Runde ein (0 = unbegrenzt) und aktiviert die Forschung Kolonialverwaltung; „Neue Runde“ zeigt Vorschau und Werte. Am Limit scheitert die Landnahme.
- Unter „Hilfe & Optionen“ wählst du bei „Benachrichtigungen“, welche Meldungen per Push kommen, zum Beispiel fertige Gebäude, Sturmangriffe auf deine Planeten oder Servernachrichten. Die Auswahl gilt für alle deine Geräte; anfangs ist alles eingeschaltet.
- Raketen: Die Raketenkrypta lagert Abfangraketen und Orbitalraketen; den Raketenangriff startest du in der Sternenkarte. Gelagerte Raketen verschrottest du kostenlos; die Raketenkrypta lässt sich nur zurückbauen, solange ihre Plätze für alle Raketen reichen.
- Zurückbauen: Ein Gebäude lässt sich Stufe für Stufe zurückbauen. Je nach Runde gibt es einen Teil der Kosten zurück oder der Rückbau kostet extra. Der Admin stellt „Rückbau-Erstattung (%)“ und „Rückbau-Dauer (% der Bauzeit)“ bei „Neue Runde“ und im Tab „Universum“ ein.
- Rundenarchiv: Jede Runde wird beim Abschluss gespeichert. In „Hilfe & Optionen“ siehst du Rangliste, Spielzeit, Rundenvergleich und einen kurzen Runden-Rewind. Der Admin schließt und löscht Runden, sieht die laufende Runde vorläufig (aktualisierbar) und jeden Teilnehmer im Detail.
- Schiffsschmiede: Jeden Auftrag der Bauliste kannst du abbrechen, bei Schiffen und Verteidigung. Die noch nicht fertigen Einheiten werden voll erstattet; schon fertige bleiben auf dem Planeten.
- Hilfe & Optionen: „Meine Aktivität & Spielzeit“ zeigt deine geschätzte aktive Spielzeit für heute, die letzten 7 Tage, die Runde und alle Runden. Die Spielaktionen pro Tag bleiben bis zum Rundenende erhalten. Nach 60 Sekunden ohne Eingabe pausiert die Erfassung.
- Stufenübersicht: Neben dem „?“ zeigt ein ▤ bei jedem Gebäude und jeder Forschung Kosten, Zeit und Wirkung der nächsten Stufen. In „Hilfe & Optionen“ stellst du ein, ob die Tabelle immer, als Symbol oder gar nicht erscheint.
- Bergungsbarke und Trümmerfelder: Zerstörte Schiffe hinterlassen nach einer Schlacht ein Trümmerfeld aus Adamant und Psikristall. Die Sternenkarte zeigt es allen Spielern; mit dem neuen Auftrag „Bergung“ holt eine Flotte mit Bergungsbarke es heim.
- Urlaubsmodus: In den Optionen pausierst du dein Konto, wenn nichts mehr läuft. Die Produktion ruht, Planeten und Monde sind vor neuen Flotten geschützt; Wachen bei dir fliegen heim. Der Admin legt „Mindestdauer des Urlaubsmodus (Stunden)“ (Standard 48) in „Neue Runde“ fest, ändert sie in der Runde.
- Verbandsangriff: Wer einen Sturmangriff unterwegs hat, eröffnet einen Angriffsverband und lädt Gildenmitglieder oder Freunde ein. Alle kämpfen gemeinsam in einer Schlacht, die Beute teilt sich nach Laderaum, der Bericht zeigt jeden Angreifer. Grenzen setzt der Admin pro Runde.
- Vermessung: Mit der Forschung Auspex-Kartographie vermessen Spähschädel freie Positionen vor der Landnahme. Mehr Spähschädel und Stufen zeigen mehr, weite Flüge sind gefährlicher. Eine Kolonie dort erhält die gemessenen Werte; ohne Kolonie verfallen sie nach 30 Tagen.
- Wache stellen: Schicke eine Flotte für 0 bis 32 Stunden zum Planeten eines Gildenmitglieds oder Freundes; sie verteidigt ihn in jedem Kampf. Der Admin legt fest, wer halten darf („Verbündete für Halten und Verband“) und ab wann der Auspex-Bericht sie getrennt zeigt.
- Warp-Tor: Das dritte Mondgebäude versetzt in der Flotte ausgewählte Schiffe sofort und ohne Treibstoff zu einem anderen eigenen Mond mit Warp-Tor; Rohstoffe bleiben zurück. Danach kühlen beide Tore ab, kürzer bei höherer Stufe des Starttors.

### Geändert

- Am Computer bleiben die Kopfzeile mit den Rohstoffen und das Menü links beim Scrollen sichtbar. Bricht die Kopfzeile um, verschwindet die Logo-Zeile beim Scrollen; steht das Logo neben den Rohstoffen, wird es kleiner.
- Kopfzeile: Der aktive Planet steht oben nur noch einmal. Mit mehreren Planeten oder Monden zeigt ihn die Auswahl „Aktiver Planet“, die jetzt vorne steht; mit nur einem Planeten stehen Name und Koordinaten wie bisher als Text da.
- Flottenbewegungen: In der Übersicht und unter „Flotten unterwegs“ zeigt jede eigene Flotte jetzt auch ihre Ladung, auf dem Hinflug und auf dem Rückflug.
- Forschung, Schiffsschmiede und Verteidigung: Kosten und die Liste „Benötigt“ zeigen jetzt laufend, was du dir leisten kannst, wie schon bei den Gebäuden. Ein angeklickter Knopf behält dabei den Fokus.
- Auspex-Erkundung nach klassischen Regeln: erst ab Auspex-Lehre 1. Mehr Spähschädel, mehr Schiffe und eine höhere Auspex-Lehre des Ziels erhöhen die Abwehrchance. Entdeckte Spähschädel kämpfen; ohne Überlebende kein Bericht. Der Bericht zeigt die Aktivität des Ziels.
- Tägliche Belohnung: Sie wächst mit der Runde. Es gibt die mittlere Stundenproduktion aller Spieler, am ersten Tag der Runde für 30 Minuten, bis zum 30. Tag steigend auf 90 Minuten. Ein verpasster Tag setzt nur die Anmeldeserie zurück, nicht die Belohnung.
- Telefon-Ansicht schlanker: Unten Übersicht, Bauen, Flotte, Sternenkarte und Mehr, Nachrichten hinter der Glocke. „Bauen“ merkt sich den Filter. Übersicht mit Karten „Läuft“, „Achtung“, „Bereit“ (auch leere Bauschleifen), Sternenkarte mit „⋯“-Menü, Optionen in Abschnitten. Am PC bleibt alles.
- Telefon: Alle Knöpfe, Felder, Listen und Verweise der Lexicanum-Listen sind jetzt mindestens 44 Pixel hoch und lassen sich leichter treffen. Am PC bleibt alles.

### Behoben

- Was der Admin in die Einstellungen des Universums getippt hat, geht nicht mehr verloren, wenn sich die Seite im Hintergrund neu aufbaut. Bis zum Speichern bleibt der Entwurf stehen, auch nach einer abgelehnten Eingabe.
- Ein Einladungslink zeigt bei langsamer Verbindung nicht mehr kurz das Login: Name und Passwort, die du dort schon getippt hattest, gingen beim Wechsel zur Registrierung verloren.
- Gebäude: Die Energieanzeige eines Gebäudes rechnet jetzt wie der Bauknopf mit der gedrosselten Leistung. Sie zeigt also nicht mehr „genug Energie“, während der Bau wegen fehlender Energie gesperrt ist.
- Flotte: Mit Spähschädeln im Hangar ist die Flottenseite auf dem Handy nicht mehr breiter als der Bildschirm.
- Die E-Mail-Adresse einer Einladung geht nicht mehr verloren, wenn sich die Seite im Hintergrund neu aufbaut. Das Feld „Was ist passiert?“ bei „Problem melden“ ist nach dem Absenden wieder leer.
- Gilden: Wer gerade einen Rang ohne Leserecht für den Gilden-Chat bekommen hat, sieht keine Fehlermeldung „Dazu fehlt deinem Rang das Recht.“ mehr, die eine eigene Meldung verdeckte, etwa nach der Übergabe der Gildenleitung.
- Auf dem Handy passt die Gildenseite auch bei langen Gildennamen, Kürzeln und Spielernamen auf den Bildschirm: ein Name, der nicht in eine Zeile passt, wird umgebrochen.
- Auf dem Handy passt die Rohstoffseite wieder auf den Bildschirm: jede Zeile steht als eigener Block mit allen Werten und der Leistung untereinander. Im Highscore stehen die Koordinaten des Heimatplaneten auf dem Handy klein unter dem Spielernamen, damit auch lange Namen passen.
- Korrektur zu 26.11.22: Die beiden Einträge zu den Erklärungstexten beschreiben eine Neuerung: Ein (?) neben Gebäuden, Forschungen, Schiffen und Verteidigungsanlagen klappt eine ausführliche Erklärung auf.
- Korrektur zu 26.11.22: Der Weltenbrecher ist das stärkste Schiff der Schiffsschmiede, nicht das zweitstärkste nach dem Belagerungsbomber.

## Version 26.11.22 – 13.11.2026

### Neu

- Belagerungsbomber: neues Kriegsschiff in der Schiffsschmiede, stark gegen Raketenbatterien und Lichtlanzen. Er fliegt mit dem Plasma-Impulsantrieb, ab Warp-Antrieb 8 schneller mit dem Warp-Antrieb.
- Ausführliche Erklärungstexte für Gebäude, Forschung, Schiffe und Verteidigung: Das (?) zeigt jetzt eine längere Erklärung, auch bei Schiffen und Verteidigungsanlagen.
- Erklärungstexte: Ein (?) neben Gebäuden und Forschungen klappt eine Erklärung auf. Unter „Hilfe & Optionen“ wählst du „Immer anzeigen“, „Als (?)-Symbol“ oder „Ausblenden“. Gebäude zeigen jetzt auch ihre Kurzbeschreibung.
- Neue Forschungen: Ionen-Lehre, Plasma-Lehre, Gravitonen-Mysterium und das Sternennetz der Gelehrten. Geforscht wird jetzt auf jedem deiner Planeten mit Scholarium, bezahlt auf diesem Planeten. Das Sternennetz verbindet weitere Scholarien und verkürzt so die Forschungszeit.
- Fusionssanktum: erzeugt Energie aus Promethium, mit Machina-Energetik mehr. Seinen Anteil stellst du auf der Rohstoffseite ein. Ist kein Promethium mehr da, drosselt es sich selbst, sodass der Vorrat nie unter 0 fällt.
- Problem melden: In „Hilfe & Optionen“ und bei jeder Fehlermeldung kannst du dem Admin beschreiben, was passiert ist. Fehler im Spiel werden 30 Tage gespeichert, damit der Admin sie finden und beheben kann.
- Jagdkreuzer und Vernichter: zwei neue Kriegsschiffe in der Schiffsschmiede, beide mit Warp-Antrieb.
- Sonnenreliquiar: wird in der Schiffsschmiede gebaut, fliegt nie und liefert Energie – je wärmer der Planet, desto mehr. Seinen Anteil stellst du auf der Rohstoffseite ein. Bei einem Angriff kämpft es mit und kann zerstört werden.
- Weltenbrecher: das stärkste Schiff der Schiffsschmiede, nach dem Belagerungsbomber. Sehr teuer und sehr langsam, zerstört mit Schnellfeuer fast alles, und kein Schiff und keine Verteidigung hat Schnellfeuer gegen ihn. Braucht das Gravitonen-Mysterium.
- Verlegung: ein neuer Flottenauftrag zu einem anderen eigenen Planeten. Schiffe und Ladung bleiben dort, dazu die Hälfte des verbrauchten Treibstoffs. Auf der Sternenkarte gibt es dafür einen eigenen Knopf.
- Ionenlanze, Plasmabatterie, Kleiner und Großer Schutzdom: vier neue Anlagen in der Verteidigung. Jeden Schutzdom gibt es nur einmal pro Planet. Der Belagerungsbomber hat Schnellfeuer gegen die Ionenlanze.

### Geändert

- Neue, düstere Namen: Aus Metall, Kristall und Deuterium werden Adamant, Psikristall und Promethium; alle Gebäude, Forschungen, Schiffe, Verteidigungsanlagen und Aufträge tragen neue Namen, die Galaxie heißt jetzt Sternenkarte. Werte und Spielregeln bleiben gleich.

## Version 26.11.21 – 12.11.2026

### Behoben

- Sicherheitsupdate: eine bekannte Lücke in einer verwendeten Komponente ist geschlossen.

## Version 26.11.19 – 12.11.2026

### Neu

- Neuigkeiten im Menü: Hier steht, was sich in jeder Version geändert hat. Ein Punkt am Menüeintrag zeigt eine neue Version an, bis du sie dir angesehen hast. Nach jedem Update bekommst du außerdem eine Nachricht mit den wichtigsten Änderungen.

## Version 26.11.18 – 12.11.2026

### Neu

- Wartung: Während eines Updates zeigt das Spiel eine Wartungsseite statt einer Fehlermeldung. Bist du schon im Spiel, erscheint ein Hinweis, und das Spiel lädt von selbst weiter, sobald der Server wieder da ist.

## Version 26.11.14 – 11.11.2026

### Neu

- Nanitenfabrik: halbiert die Bau- und Werftzeiten jeder Stufe und sperrt die Werft, solange sie ausgebaut wird.

## Version 26.11.12 – 11.11.2026

### Neu

- Fehlen einem Gebäude, einer Forschung oder einem Schiff Voraussetzungen, listet das Spiel jetzt alle auf, und du kannst die nächste direkt starten.

### Geändert

- Lehnst du das Angebot ab, Nova Imperium als App zu installieren, fragt das Spiel auf diesem Gerät nicht erneut.

## Version 26.11.10 – 10.11.2026

### Neu

- Neues Aussehen mit eigenen Symbolen und Schriften. Auf dem Handy führt eine Leiste unten zu Übersicht, Gebäude, Flotte, Nachrichten und „Mehr“.
- Planeten erscheinen animiert in sieben Typen. Die Animationen lassen sich unter „Hilfe & Optionen“ für dieses Gerät abschalten.

## Version 26.11.7 – 08.11.2026

### Behoben

- Wenn viele Spieler gleichzeitig handeln, geht kein Auftrag mehr verloren.

## Version 26.11.5 – 08.11.2026

### Neu

- Kolonieschiffe: Damit besiedelst du weitere Planeten und wählst oben aus, welchen du gerade verwaltest.

### Behoben

- Der Ausbau des Solarkraftwerks schlägt bei manchen Spielgeschwindigkeiten nicht mehr fehl.

## Version 26.11.3 – 07.11.2026

### Neu

- Anmeldung mit Passkey statt Passwort.
- Du kannst dein Konto selbst löschen.

### Geändert

- Ob es in einer Runde Erfolge und Tagesbelohnungen gibt, legt der Admin pro Runde fest.

## Version 26.11.2 – 07.11.2026

### Neu

- Erfolge und eine Tagesbelohnung, die du abholen kannst.
- Gilden mit eigenem Profiltext.
- Benachrichtigungen im Browser, wenn du sie einschaltest.
- Vor einem Gebäudeausbau zeigt das Spiel, wie sich deine Energie ändert.
- Passwort vergessen: Verschickt der Server E-Mails, setzt du es per E-Mail zurück. Ist es eingeschaltet, fragt die Anmeldung nach dem Passwort zusätzlich einen Code per E-Mail ab.

### Geändert

- Die gewählte Ansicht bleibt beim Neuladen erhalten, fertige Aufträge erscheinen ohne Neuladen, und Bauknöpfe werden aktiv, sobald genug Rohstoffe da sind.

### Behoben

- Auf dem Handy bleibt die Anmeldung oben beim Kopf der Seite.

## Version 26.11.1 – 07.11.2026

### Neu

- Nova Imperium lässt sich als App auf dem Gerät installieren.

## Version 26.11.0 – 07.11.2026

### Neu

- Die erste Version: Gebäude, Rohstoffe, Forschung, Schiffswerft, Verteidigung, Flotten, Galaxie, Nachrichten und Highscore.
