# Tajny Santa

Mała strona do rodzinnego losowania prezentów dla 4 osób: Sewy, Saszy, Lidii i Vitalija.

1. Każdy dostaje mailem osobisty link.
2. Na telefonie wpisuje swoją wish listę (tekst, linki, zdjęcia), wymyśla hasło i klika „Wyślij”. Od tej chwili lista jest zamknięta.
3. Gdy przyjdzie czwarta lista, losowanie odbywa się samo, od razu i tylko raz.
4. Każdy dostaje drugiego maila. Po wpisaniu swojego hasła widzi, kogo wylosował, i wish listę tej osoby.

**Jak to działa:**
- Program działa na Twoim komputerze. Wyświetla stronę, przyjmuje listy, robi losowanie i wysyła maile z Twojego Gmaila.
- Darmowy tunel Cloudflare (bez konta) sprawia, że strona jest widoczna w internecie i rodzina może ją otworzyć z telefonu.

Wszystko jest darmowe, bez karty i bez własnej domeny.

> **Ważne:** komputer musi być **włączony, podłączony do internetu i nieuśpiony**, a okno programu otwarte, aż wszyscy wyślą listy i obejrzą wyniki.

---

## Najprościej

1. Zainstaluj Node.js: https://nodejs.org (przycisk LTS).
2. Pobierz ZIP z tej strony (zielony przycisk Code → Download ZIP) i rozpakuj.
3. Kliknij dwa razy `URUCHOM-Windows.bat` (Windows) albo `URUCHOM-Mac.command` (Mac: prawy przycisk → Otwórz).
4. Odpowiedz na pytania. Program sam wyśle wszystkim linki mailem.

Niżej to samo bardziej szczegółowo.

## Uruchomienie krok po kroku

### 1. Zainstaluj Node.js (raz)

Wejdź na <https://nodejs.org>, pobierz wersję **LTS** i zainstaluj ją, klikając „Dalej”.

### 2. Utwórz hasło aplikacji Gmail (raz)

Program wysyła maile z Twojego Gmaila. Potrzebuje do tego specjalnego **hasła aplikacji**. To nie jest Twoje zwykłe hasło.

1. Włącz weryfikację dwuetapową, jeśli jeszcze jej nie masz: <https://myaccount.google.com/signinoptions/twosv>
2. Wejdź na <https://myaccount.google.com/apppasswords>
3. Wpisz nazwę „Tajny Santa” i kliknij **Utwórz**.
4. Skopiuj 16 liter, które się pokażą. Za chwilę wkleisz je do programu.

Jeśli strona z hasłami aplikacji pisze, że ta opcja jest niedostępna, sprawdź, czy weryfikacja dwuetapowa na pewno jest włączona.

### 3. Pobierz program

1. Na stronie repozytorium kliknij zielony przycisk **Code**, a potem **Download ZIP**.
2. Rozpakuj ZIP, na przykład na Pulpit. Powstanie folder `tajny-santa-main`.

### 4. Otwórz okno poleceń w tym folderze

- **Windows:** wejdź do folderu `tajny-santa-main`, kliknij w pasek adresu u góry okna, wpisz `cmd` i naciśnij Enter. Otworzy się czarne okno.
- **Mac:** otwórz aplikację **Terminal**, wpisz `cd ` (ze spacją na końcu), przeciągnij folder `tajny-santa-main` do okna Terminala i naciśnij Enter.

### 5. Zainstaluj i uruchom

W tym oknie wpisz (raz):

```bash
npm install
```

Potem, za każdym razem, gdy chcesz uruchomić program:

```bash
npm start
```

Przy pierwszym uruchomieniu program zapyta o:
- Twój adres Gmail,
- hasło aplikacji z kroku 2,
- adresy e-mail Sewy, Saszy, Lidii i Vitalija.

Zapisze je tylko na Twoim komputerze, w pliku `ustawienia.json`. Ten plik nie trafia do repozytorium.

Potem program:
1. sprawdzi połączenie z Gmailem,
2. przygotuje losowanie (klucze i osobiste linki),
3. pobierze i uruchomi tunel,
4. pokaże adres strony, na przykład `https://jakies-slowa.trycloudflare.com/`.

### 6. Wyślij zaproszenia

W oknie programu wpisz `z` i naciśnij Enter. Każda osoba dostanie maila ze swoim osobistym linkiem.

**Menu programu** (wpisz literę i naciśnij Enter):

| Litera | Co robi |
|---|---|
| `z` | Wysyła zaproszenia (tylko tym, którzy jeszcze ich nie dostali) |
| `s` | Pokazuje stan: ile list jest gotowych, czy było losowanie, czy maile wyszły. Bez treści i wyników. |
| `w` | Wysyła ponownie brakujące maile. Nie losuje od nowa. |
| `k` | Kończy program. Strona przestaje działać. |

Losowanie i maile z wynikiem dzieją się **same**, gdy przyjdzie czwarta lista. Nie musisz nic klikać.

### Próba przed prawdziwym losowaniem

Przy pierwszym uruchomieniu wpisz jako adresy uczestników swoje aliasy Gmaila, np. `twojadres+sewa@gmail.com`, `twojadres+lidia@gmail.com` itd. Wszystkie maile przyjdą wtedy do Ciebie.

Po udanej próbie:
1. zakończ program (`k`),
2. wpisz `npm run reset`, potem `KASUJ`, a na pytanie o ustawienia odpowiedz `t`,
3. wpisz `npm start` i podaj prawdziwe adresy,
4. wpisz `z`.

---

## Co zrobić, gdy…

### …ktoś nie dostał maila
1. Niech sprawdzi folder **Spam** i zakładkę **Oferty**.
2. W oknie programu wpisz `s`. Jeśli przy „Zaproszenia” albo „Maile z wynikiem” widać czyjeś imię, wpisz `w`.
3. Jeśli według programu mail wyszedł, a go nie ma, sprawdź w Gmailu w **Wysłanych**, czy adres jest poprawny.

### …komputer się wyłączył albo zrestartował
Otwórz okno poleceń w folderze programu i wpisz `npm start`. Wszystkie dane zostają.

Adres strony może się wtedy zmienić. Program sam to zauważy i wyśle wszystkim nowe linki („To jest nowy link. Poprzedni już nie działa.”). Osoby, które już wysłały listę, dostaną nowy link razem z wynikiem.

### …ktoś zapomniał hasła
Hasła **nie da się odzyskać ani zresetować**. Nikt go nie zna, także Ty i program. Tak ma być, bo inaczej dałoby się podejrzeć wynik.

Jedyne wyjście to zacząć od nowa:
1. `k`,
2. `npm run reset` i `KASUJ`,
3. `npm start`,
4. `z`.

Wszyscy dostaną nowe linki i muszą jeszcze raz wysłać listy.

### …po świętach chcesz wszystko usunąć
1. W oknie programu wpisz `k`.
2. Wpisz `npm run reset`, potem `KASUJ` i `t`. Kasuje to listy, klucze, wynik oraz Twoje ustawienia z hasłem aplikacji.
3. Usuń cały folder `tajny-santa-main` i opróżnij Kosz.
4. Usuń hasło aplikacji „Tajny Santa” na <https://myaccount.google.com/apppasswords>.
5. Jeśli chcesz, usuń maile z „Wysłanych” w Gmailu.
6. Jeśli chcesz, usuń też repozytorium na GitHubie: **Settings** → na samym dole **Delete this repository**.

---

## Jak dbamy o tajność

- Link wygląda tak: `https://…/#t=TOKEN`. Token (32 losowe bajty) jest po `#`, więc nie trafia do serwera ani do tunelu.
- **Sam link nie wystarczy**, bo maile wychodzą z Twojego Gmaila i linki widać w „Wysłanych”. Do wyniku potrzebne jest hasło, które zna tylko dana osoba.
- Hasło nigdy nie opuszcza telefonu. Telefon:
  - tworzy parę kluczy tej osoby, a klucz prywatny szyfruje kluczem z hasła (PBKDF2-SHA256, 600 000 iteracji, losowa sól),
  - szyfruje całą listę (tekst, linki, zdjęcia) losowym kluczem K,
  - szyfruje K kluczem publicznym serwera.
- Na serwer trafiają tylko dane zaszyfrowane, klucz publiczny i sól.
- Losowanie dzieje się w chwili przyjścia 4. listy. Wszystkie zapisy idą po kolei (blokada), więc losowanie jest zawsze tylko jedno:
  - permutacja z kryptograficznego generatora (Fisher-Yates bez modulo bias), a gdy ktoś trafi na siebie, losowanie całości od nowa,
  - każda osoba dostaje paczkę: imię wylosowanej osoby, jej klucz K i identyfikator pliku. Paczka ma zawsze tę samą długość i jest zaszyfrowana kluczem publicznym tej osoby,
  - w tym samym zapisie program usuwa klucz prywatny serwera, zaszyfrowane klucze K i powiązania osoba–plik,
  - na końcu wysyła maile, w których **nie ma** imienia wylosowanej osoby.
- Wyniku i treści list nie ma nigdzie w jawnej postaci: ani w plikach w folderze `dane`, ani w oknie programu, ani w mailach.
- Serwer udostępnia tylko pliki strony. Folderu `dane`, ustawień ani kodu serwera nie da się pobrać przez internet.
- Biblioteki: tweetnacl 1.0.3 (ten sam plik w przeglądarce i w programie) oraz WebCrypto. Żadnych własnych algorytmów.
- Strona ma `noindex`, `referrer: no-referrer` i blokadę obcych skryptów (Content-Security-Policy). Cudze treści wstawiane są tylko jako tekst.

### Uczciwie: czego to NIE chroni

Celem jest to, żeby **nic nie dało się zobaczyć przypadkiem ani po losowaniu**. Właścicielka komputera (Sasza), działając celowo, mogłaby:

1. **Przed losowaniem przerobić program**, żeby zapisywał wynik albo klucze. To ograniczenie przyjęłyśmy świadomie.
2. **Przed losowaniem odczytać listy.** Do losowania w pliku `dane/stan.json` jest klucz prywatny serwera. Ktoś, kto celowo napisze kod odszyfrowujący, mógłby przeczytać wish listy. Wyniku i tak by nie poznał, bo jeszcze nie istnieje. Po losowaniu klucz jest kasowany.
3. **Zgadywać słabe hasła.** Zaszyfrowane klucze prywatne i sole leżą na tym komputerze. PBKDF2 z 600 000 iteracji mocno to spowalnia, ale hasła typu `sewa1234` da się odgadnąć. Dlatego prosimy o kilka przypadkowych słów.
4. **Otworzyć cudzy link z „Wysłanych”** i wysłać listę za kogoś, zanim ta osoba to zrobi. Wyszłoby to na jaw, bo ta osoba zobaczyłaby „lista już wysłana”.

Poza tym:
- Sasza sama bierze udział, więc zna swoją parę. To nieuniknione w każdym losowaniu.
- Skasowane pliki mogą fizycznie zostać na dysku, dopóki system ich nie nadpisze. Są w nich jednak tylko dane zaszyfrowane.
- Darmowy tunel Cloudflare „bez konta” nie ma gwarancji działania. Gdy się zerwie, program sam go wznowi i wyśle nowe linki.

---

## Pliki

| Plik / folder | Do czego |
|---|---|
| `index.html`, `css/`, `js/app.js` | Strona: ekrany i formularz |
| `js/santa.js` | Szyfrowanie w przeglądarce i połączenie z serwerem |
| `lib/nacl-fast.min.js` | Biblioteka szyfrująca tweetnacl 1.0.3 |
| `fonts/` | Kroje Cormorant Garamond i Manrope (z polskimi znakami, licencja OFL) |
| `serwer/start.js` | Główny program (`npm start`) |
| `serwer/rdzen.js` | Dane, losowanie i maile |
| `serwer/aplikacja.js` | Serwer stron |
| `serwer/poczta.js` | Treść maili i wysyłka przez Gmail |
| `serwer/tunel.js` | Tunel Cloudflare |
| `serwer/reset.js` | Kasowanie wszystkiego (`npm run reset`) |
| `tests/` | Testy automatyczne i podgląd z przykładowymi danymi |

Tworzone na komputerze, nigdy w repozytorium: `ustawienia.json`, `dane/`, `narzedzia/`.

## Testy

```bash
npm test
```

```bash
node tests/program-test.js
```

```bash
node tests/e2e-browser.js folder_ze_zdjęciami_jpg
```

- `npm test` sprawdza:
  - 10 000 losowań i równy rozkład 9 układów,
  - 3 listy kontra 4 listy,
  - dwa jednoczesne wysłania,
  - odrzucenie drugiego wysłania i brak podwójnego zapisu po błędzie sieci,
  - złe hasło i cudzy token,
  - brak wyniku, treści i kluczy po losowaniu,
  - równą długość paczek,
  - polskie znaki, emoji i 6 zdjęć,
  - maile i serwer HTTP.
- `program-test.js` uruchamia cały program z udawanym Gmailem i tunelem, łącznie z zerwaniem tunelu i automatycznym wysłaniem nowych linków.
- `e2e-browser.js` przechodzi całą ścieżkę na prawdziwej stronie w przeglądarce Chromium (wymaga Playwright).
