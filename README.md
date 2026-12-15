# Tajny Santa

Mała strona do rodzinnego losowania prezentów dla 4 osób: Sewy, Saszy, Lidii i Vitalija.

1. Każdy dostaje mailem osobisty link.
2. Na telefonie wpisuje swoją wish listę (tekst, linki, zdjęcia), wymyśla hasło i klika „Wyślij”. Od tej chwili lista jest zamknięta.
3. Gdy przyjdzie czwarta lista, losowanie odbywa się samo, od razu i tylko raz.
4. Każdy dostaje drugiego maila. Po wpisaniu swojego hasła widzi, kogo wylosował, i wish listę tej osoby.

Wszystko jest darmowe: strona na GitHub Pages, serwer w Google Apps Script, maile z Gmaila, pliki na Dysku Google. Nie trzeba karty ani własnej domeny.

---

## Co gdzie jest

| Plik / folder | Do czego |
|---|---|
| `index.html`, `css/`, `js/app.js` | Strona: ekrany i formularz |
| `js/santa.js` | Szyfrowanie w przeglądarce i połączenie z serwerem |
| `js/config.js` | Adres serwera Apps Script (jedyna rzecz do wpisania w stronie) |
| `lib/nacl-fast.min.js` | Biblioteka szyfrująca tweetnacl 1.0.3 |
| `fonts/` | Kroje Cormorant Garamond i Manrope (z polskimi znakami, licencja OFL) |
| `apps-script/Code.gs` | Serwer: wkleja się go do Google Apps Script |
| `apps-script/nacl.gs` | Ta sama biblioteka tweetnacl dla Apps Script |
| `tests/` | Testy automatyczne i podgląd z przykładowymi danymi |

---

## Uruchomienie krok po kroku

### 1. GitHub Pages (strona)

1. Na GitHubie utwórz **publiczne** repozytorium `tajny-santa` i wgraj do niego te pliki.
2. W repozytorium wejdź w **Settings → Pages**.
3. W „Build and deployment” wybierz **Source: Deploy from a branch**, gałąź **main**, folder **/ (root)**, kliknij **Save**.
4. Po 1–2 minutach strona będzie pod adresem `https://TWOJ-LOGIN.github.io/tajny-santa/`.

### 2. Google Apps Script (serwer)

1. Wejdź na <https://script.google.com> i kliknij **Nowy projekt**. Nazwij go „Tajny Santa”.
2. W pliku `Kod.gs` (albo `Code.gs`) usuń wszystko i wklej całą zawartość `apps-script/Code.gs`.
3. Kliknij **+** obok „Pliki”, wybierz **Skrypt**, nazwij go `nacl` i wklej całą zawartość `apps-script/nacl.gs`.
4. Na górze `Code.gs`, w `CONFIG`, wpisz:
   - `PAGE_URL`: adres strony z GitHub Pages,
   - przy każdej osobie jej adres e-mail.

   Prawdziwe adresy wpisuj **tylko tutaj, w edytorze Google**, nigdy w repozytorium.
5. Zapisz (ikona dyskietki).
6. Wybierz na górze funkcję **setup** i kliknij **Uruchom**.
7. Google poprosi o zgodę. Zobaczysz ekran **„Google nie zweryfikował tej aplikacji”**. To normalne, bo to Twój własny skrypt. Kliknij:
   **Zaawansowane** → **Otwórz Tajny Santa (niebezpieczne)** → **Zezwól**.
8. Kliknij **Wdróż → Nowe wdrożenie**. Przy „Wybierz typ” kliknij zębatkę i wybierz **Aplikacja internetowa**.
   - Wykonaj jako: **Ja**
   - Kto ma dostęp: **Każdy**

   Kliknij **Wdróż** i skopiuj **adres URL aplikacji internetowej** (kończy się na `/exec`).
9. Wklej ten adres do `js/config.js` zamiast `WKLEJ_TUTAJ_ADRES_APLIKACJI_APPS_SCRIPT` i wgraj zmianę na GitHuba.
10. Uruchom **sendInvites**. Każda osoba dostanie maila z osobistym linkiem.

**Zmiana kodu Apps Script później:** **Wdróż → Zarządzaj wdrożeniami** → ołówek → **Wersja: Nowa wersja** → **Wdróż**. Nie twórz nowego wdrożenia, bo zmieni się adres i strona przestanie działać.

**Wklejasz nowszy `Code.gs`?** Pamiętaj, żeby znowu wpisać adresy e-mail w `CONFIG`. Po `setup()` serwer korzysta z adresów zapisanych podczas przygotowania.

---

## Funkcje do uruchamiania z edytora

| Funkcja | Co robi |
|---|---|
| `setup()` | Tworzy klucze, tokeny i folder na Dysku. Nie nadpisuje istniejących danych. |
| `sendInvites()` | Wysyła zaproszenia (tylko te, które jeszcze nie wyszły). |
| `status()` | Pokazuje liczbę gotowych list, czy było losowanie i czy maile wyszły. Bez treści i wyników. |
| `resendEmails()` | Wysyła maile, które się nie udały. Nie losuje ponownie. |
| `resetAll()` | Kasuje wszystko. Żeby zadziałała, trzeba ją uruchomić **dwa razy w ciągu 2 minut**. |

Wyniki funkcji widać na dole edytora, w „Dzienniku wykonywania”.

---

## Co zrobić, gdy…

### …ktoś nie dostał maila
1. Niech sprawdzi folder **Spam** i **Oferty**.
2. Uruchom `status()`. Jeśli przy „Zaproszenia” albo „Maile z wynikiem” widać czyjeś imię, uruchom `resendEmails()`.
3. Jeśli według `status()` mail wyszedł, a go nie ma, sprawdź w **Wysłanych**, czy adres jest poprawny.

### …ktoś zapomniał hasła
Hasła **nie da się odzyskać ani zresetować**. Nikt go nie zna, także Ty i serwer. Tak ma być, bo inaczej dałoby się podejrzeć wynik.
Jedyne wyjście to zacząć od nowa:
1. `resetAll()` (dwa razy),
2. `setup()`,
3. `sendInvites()`.

Wszyscy dostaną nowe linki i muszą jeszcze raz wysłać listy.

### …po świętach chcesz wszystko usunąć
1. W Apps Script uruchom `resetAll()` (dwa razy). Kasuje klucze, tokeny i wyniki, a folder z zaszyfrowanymi listami przenosi do Kosza.
2. Na Dysku Google otwórz **Kosz** i usuń na zawsze folder „Tajny Santa – zaszyfrowane listy”.
3. W Apps Script: **Wdróż → Zarządzaj wdrożeniami → Archiwizuj**, a potem usuń cały projekt (Mój Dysk → projekt „Tajny Santa” → Przenieś do kosza).
4. Na GitHubie: repozytorium → **Settings** → na samym dole **Delete this repository**. Strona przestanie działać.
5. W Gmailu możesz usunąć maile z „Wysłanych”.

---

## Jak dbamy o tajność

- Link wygląda tak: `https://…/#t=TOKEN`. Token (32 losowe bajty) jest po `#`, więc nie trafia do logów serwerów.
- **Sam link nie wystarczy**, bo maile wychodzą z Twojego Gmaila i linki widać w „Wysłanych”. Do wyniku potrzebne jest hasło, które zna tylko dana osoba.
- Hasło nigdy nie opuszcza telefonu. Telefon:
  - tworzy parę kluczy tej osoby, a klucz prywatny szyfruje kluczem z hasła (PBKDF2-SHA256, 600 000 iteracji, losowa sól),
  - szyfruje całą listę (tekst, linki, zdjęcia) losowym kluczem K,
  - szyfruje K kluczem publicznym serwera.
- Na serwer trafiają tylko dane zaszyfrowane, klucz publiczny i sól.
- Losowanie dzieje się na serwerze w chwili przyjścia 4. listy, pod blokadą (`LockService`), więc zawsze tylko raz:
  - permutacja z kryptograficznego generatora (Fisher-Yates bez modulo bias), a gdy ktoś trafi na siebie, losowanie całości od nowa,
  - każda osoba dostaje paczkę: imię wylosowanej osoby, jej klucz K i identyfikator pliku. Paczka ma zawsze tę samą długość i jest zaszyfrowana kluczem publicznym tej osoby,
  - potem serwer trwale usuwa swój klucz prywatny, zaszyfrowane klucze K i powiązania osoba–plik,
  - na końcu wysyła maile, w których **nie ma** imienia wylosowanej osoby.
- Wyniku i treści list nie ma nigdzie w jawnej postaci: ani w danych skryptu, ani w plikach, ani w logach, ani w mailach.
- Biblioteki: tweetnacl 1.0.3 (ta sama w przeglądarce i w Apps Script) oraz WebCrypto. Żadnych własnych algorytmów.
- Strona ma `noindex`, `referrer: no-referrer` i blokadę obcych skryptów (Content-Security-Policy). Cudze treści wstawiane są tylko jako tekst.

### Uczciwie: czego to NIE chroni

Celem jest to, żeby **nic nie dało się zobaczyć przypadkiem ani po losowaniu**. Właścicielka konta Google (Sasza), działając celowo, mogłaby:

1. **Przed losowaniem przerobić kod serwera**, żeby zapisywał wynik albo klucze. To ograniczenie przyjęłyśmy świadomie.
2. **Przed losowaniem odczytać listy.** W ustawieniach projektu (Właściwości skryptu) jest wtedy klucz prywatny serwera, a na Dysku zaszyfrowane listy. Ktoś, kto celowo napisze kod odszyfrowujący, mógłby przeczytać wish listy. Wyniku i tak by nie poznał, bo jeszcze nie istnieje. Po losowaniu ten klucz jest kasowany.
3. **Zgadywać słabe hasła.** Zaszyfrowane klucze prywatne i sole są zapisane na koncie Google. PBKDF2 z 600 000 iteracji mocno to spowalnia, ale hasła typu `sewa1234` da się odgadnąć. Dlatego prosimy o kilka przypadkowych słów.
4. **Otworzyć cudzy link z „Wysłanych”** i wysłać listę za kogoś, zanim ta osoba to zrobi. Wyszłoby to na jaw, bo ta osoba zobaczyłaby „lista już wysłana”.

Poza tym:
- Sasza sama bierze udział, więc zna swoją parę. To nieuniknione w każdym losowaniu.
- Dane leżą (zaszyfrowane) na serwerach Google i GitHuba.

---

## Testy

Wymagają Node.js. Testy przeglądarkowe dodatkowo wymagają Playwright z Chromium.

```bash
node tests/run-tests.js
```

```bash
node tests/e2e-browser.js folder_ze_zdjęciami_jpg
```

`run-tests.js` uruchamia prawdziwe `Code.gs` i `nacl.gs` na makietach usług Google. Sprawdza:
- 10 000 losowań i równy rozkład 9 układów,
- 3 listy kontra 4 listy,
- dwa jednoczesne wysłania z osobnych procesów,
- odrzucenie drugiego wysłania i brak podwójnego zapisu po błędzie sieci,
- złe hasło i cudzy token,
- brak wyniku, treści i kluczy na serwerze po losowaniu,
- równą długość paczek,
- polskie znaki, emoji i 6 zdjęć,
- ponowną wysyłkę maili i `resetAll()`.

`e2e-browser.js` przechodzi całą ścieżkę na prawdziwej stronie w Chromium:
- szkic,
- odrzucanie linków `javascript:`,
- zmniejszanie zdjęć i usuwanie GPS,
- wysłanie, losowanie i wynik,
- `<script>` w liście niczego nie uruchamia.

Podgląd wyglądu z przykładowymi danymi (bez serwera):

```bash
tests/make-podglad.sh /tmp/podglad
```
