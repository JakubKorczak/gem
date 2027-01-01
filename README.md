# GEM Kompas

Mobilny widok notowań i wykresów porównawczych. Pasek **Decyzja GEM** nad wykresem pokazuje miesięczną decyzję strategii Global Equity Momentum. Po dotknięciu otwiera ustawienie pozycji, wyniki i przewodnik.

## Uruchomienie

```bash
npm install
npm run dev
```

Aplikacja będzie dostępna pod adresem `http://127.0.0.1:5173`.

## Reguła

Raz w miesiącu aplikacja:

1. porównuje stopę zwrotu z ostatnich 12 miesięcy dla EIMI, IWDA i CNDX,
2. sprawdza, czy zwycięzca części akcyjnej pokonuje IB01,
3. przy sygnale risk-on wskazuje zwycięzcę akcyjnego, a przy risk-off wybiera silniejszy z CBU0 i IB01.

Jeżeli w aplikacji ustawiono obecną pozycję, zmiana następuje dopiero wtedy, gdy nowy kandydat ma stopę zwrotu wyższą o co najmniej 3 punkty procentowe. Bufor ogranicza zbędne transakcje przy niewielkich różnicach między aktywami. Nie dotyczy to obowiązkowego wyjścia z ETF-u akcyjnego po pojawieniu się trybu ochronnego: wtedy aplikacja zawsze wybiera silniejszy z CBU0 i IB01.

Sygnał jest wyliczany wyłącznie dla dokładnie oczekiwanej ostatniej sesji LSE zakończonego miesiąca oraz analogicznej sesji rok wcześniej. Wszystkie aktywa muszą mieć notowania z obu tych dat, w USD i na LSE. Brak lub niespójność choćby jednego notowania zatrzymuje publikację sygnału zamiast przesuwać cały okres wstecz. Rok bez zweryfikowanego kalendarza LSE również nie generuje aktywnej decyzji.

Serwer pobiera dane z Yahoo Finance i przechowuje poprawny sygnał przez 15 minut. Odpowiedzi HTTP sygnału nie są buforowane. Dodatkowe źródło EODHD jest domyślnie wyłączone. Przed transakcją należy potwierdzić dane oraz ticker u brokera.

## Wykresy i notowania

W oknie **Instrumenty** wybierz jeden z dwóch zestawów.

- **GEM · USD** (domyślny) obejmuje EIMI, IWDA, CNDX, CBU0 i IB01.
- **BETA ETF · PLN** obejmuje ETFBM40TR, ETFBW20TR, ETFBNDXPL, ETFBSPXPL, ETFBS80TR, ETFBCASH i ETFBTBSP.

Zestaw zastępuje zaznaczenie. Przed naciśnięciem **Zapisz** możesz zmienić skład lub dodać indeksy WIG, WIG20, mWIG40, sWIG80, S&P 500, Nasdaq 100 i DAX. Zamknięcie okna bez zapisu anuluje zmiany.

Przeglądarka zapamiętuje ostatnią zapisaną listę, zakres wykresu, ukryte linie oraz motyw. Po zmianie składu listy wszystkie linie znów są widoczne. Ustawienia widoku nie zmieniają pozycji w portfelu ani reguł sygnału.

Wykres liczy procentową zmianę każdego instrumentu osobno. Wybrany okres liczy się wstecz od ostatniej ceny danej serii. Bazą jest jej pierwsza dostępna cena w tym okresie. Oś obejmuje sumę dat, a pod legendą widać różniące się terminy. Krótszy zakres nie stanowi pełnej rocznej stopy zwrotu. Braki jednego ETF-u nie skracają wykresów pozostałych. Pokazuje wyniki w walutach lokalnych, bez przeliczenia kursów. Każda linia kończy się na ostatnim dostępnym notowaniu danego instrumentu. Dotknięcie etykiety ukrywa lub przywraca linię. Miniwykresy w notowaniach pokazują ostatnią sesję. Dotknięcie notowania otwiera szczegóły zmiany względem poprzedniego zamknięcia oraz czas polski. Ceny mogą być opóźnione.

- `/api/quotes` pobiera z Yahoo Finance dane sesji co minutę (interwał 5 minut). Sprawdza symbol, rynek, walutę, cenę i czas. Zmiana odnosi się do `previousClose`.
- `/api/quotes?history=1` pobiera roczną serię dzienną z GPW Benchmark dla polskich indeksów i z Yahoo Finance dla pozostałych instrumentów. Dla ETF-ów GEM pobierane są dwa lata, z których serwer wybiera ostatni rok, aby zachować cenę bazową. Cache serwera trwa 15 minut. Wykres może uwzględnić nowsze notowanie z kolejnej sesji. Historia porównawcza nie jest podstawą obliczania sygnału GEM.
- Oba warianty przyjmują parametr `symbols` z listą symboli oddzielonych przecinkiem, np. `WIG.WA,IWDA.L`. Bez niego zwracają pięć ETF-ów. Błąd pojedynczego instrumentu nie blokuje pozostałych. Service worker nie zapisuje tych odpowiedzi.

## Przypomnienie i instalacja na telefonie

- GEM Kompas można zainstalować jako PWA z menu przeglądarki lub przyciskiem instalacyjnym, jeżeli przeglądarka go udostępnia. Na iPhonie użyj **Udostępnij → Do ekranu głównego**.
- Po co najmniej jednym poprawnym pobraniu danych aplikacja zapisuje zweryfikowany, wersjonowany snapshot ostatniego sygnału. Dane są oznaczane jako aktualne online, aktualne z pamięci albo stare. Snapshot z wcześniejszego miesiąca pozostaje dostępny wyłącznie informacyjnie i nie pokazuje instrukcji kupna ani sprzedaży.
- Service worker przekazuje odpowiedzi API bezpośrednio do aplikacji. Błąd weryfikacji unieważnia zapis do celów transakcyjnych również po ponownym uruchomieniu offline. Poprawne pobranie przywraca decyzję. Stare zapisy v3 migrują tylko do odczytu. Zwykła utrata sieci pozostawia ważny zapis v4 do końca miesiąca.
- Jeżeli planowany dzień decyzji już minął, aplikacja nie blokuje użytkownika komunikatem „nie składaj zlecenia”, tylko wyjaśnia, że zamknięty sygnał nadal obowiązuje do kolejnego terminu i przypomina o potwierdzeniu cen u brokera.

## Kalendarz i kontrola źródeł

1 stycznia 2027 r. sprawdzono [kalendarz LSE](https://www.londonstockexchange.com/en/resources/markets-products/business-days) na 2027 r. z testami w `src/calendar.test.ts`. Dni 24 i 31 grudnia są sesjami skróconymi. Przed grudniem sprawdź kolejny rok oraz komunikaty o zmianach. Zaktualizuj testy świąt, ICS, API i pierwszego niepotwierdzonego roku przed podniesieniem granicy w `src/calendar.ts`.

Opcjonalne źródło [EODHD](https://eodhd.com/financial-apis/api-for-historical-data-and-volumes) wymaga serwerowego `EODHD_API_TOKEN`. Nie używaj prefiksu `VITE_`. Sam klucz nie włącza dodatkowych danych w aplikacji.

1. Przed aktywacją potwierdź dostęp, koszt i warunki prezentacji danych. W środowisku z kluczem uruchom `npm run verify:eodhd -- CNDX.L` lub bez symbolu dla całego GEM. Polecenie porównuje ceny z Yahoo dla okresu 31.12.2025–31.12.2026, w tym 2 i 5 stycznia oraz końce miesięcy. Korzysta z limitu zapytań. Osobno potwierdź brakujące zamknięcia u źródła giełdowego oraz zasady korekt. Sam raport nie włącza integracji.
2. Ustaw `GEM_EODHD_CHART` tylko dla zatwierdzonych symboli, np. `CNDX.L` (lista oddzielona przecinkami). Wykres uzupełnia wyłącznie brakujące sesje LSE sprzed bieżącego dnia, pozostawia ceny Yahoo i oznacza uzupełnienia w stopce. Po weryfikacji skorygowanej serii ustaw oddzielnie `GEM_EODHD_SIGNAL`. Tylko brak ceny granicznej w poprawnej odpowiedzi Yahoo uruchamia próbę zastąpienia całej serii danego ETF-u dla sygnału.
3. Adapter potwierdza w [wykazie LSE](https://eodhd.com/financial-apis/covered-tickers-eodhd) kod, ISIN, rynek, typ i USD. Wymaga co najmniej dwóch wspólnych sesji i zgodności wszystkich wspólnych cen danego rodzaju z tolerancją względną 0,000001 na reprezentację liczb. Brak potwierdzenia pozostawia lukę. Cena NAV, inny rynek i sąsiednia sesja nie zastępują zamknięcia. Próby źródeł mają łącznie do 15 s oczekiwania na sieć.
4. Aby wyłączyć źródło, usuń symbol z odpowiednich list i uruchom serwer ponownie z nową konfiguracją. Odśwież dane na urządzeniach. Urządzenie offline nie otrzyma zmiany przed połączeniem z serwerem.

## Wdrożenie na Vercel

Projekt zawiera gotową konfigurację Vercela: frontend jest budowany przez Vite do katalogu `dist`, a endpoint `/api/market` działa jako Vercel Function.

1. Umieść projekt w repozytorium GitHub, GitLab albo Bitbucket.
2. W Vercelu wybierz **Add New → Project** i zaimportuj repozytorium.
3. Pozostaw wykryty preset **Vite** i kliknij **Deploy**. Domyślna konfiguracja Yahoo nie wymaga zmiennych środowiskowych.

Przed wysłaniem zmian możesz sprawdzić projekt lokalnie:

```bash
npm ci
npm test
npm run lint
npm run build
git diff --check
```

Po zalogowaniu w Vercel CLI można dodatkowo odtworzyć produkcyjny build poleceniem `vercel build --prod`.

## Raport walidacji strategii

Czysty silnik backtestu wyznacza sygnał na zamknięciu miesiąca i wykonuje go dopiero po cenie zamknięcia następnej wspólnej sesji, aby nie przypisywać nowej pozycji ruchu sprzed możliwego zlecenia. Historyczne month-endy pochodzą z serii referencyjnej `^FTSE` dla LSE i `SPY` dla rynku USA. Brak notowania któregokolwiek aktywa w oczekiwanym month-end przerywa raport zamiast przesuwać okres wstecz. Raport porównuje progi 0/1/2/3/5 p.p., koszty 0/10/25 punktów bazowych, wariant UCITS z CNDX i bez CNDX, rozszerzone proxy EEM/URTH/QQQ/IEF/BIL oraz klasyczny punkt odniesienia SPY/VEU/AGG. Podaje między innymi CAGR, zmienność, dzienne i miesięczne obsunięcia, obrót, czas w aktywach, liczbę zmian i potencjalnych zdarzeń podatkowych. Nie zakłada jednej stawki podatku i nie zmienia automatycznie ustawień aplikacji.

```bash
npm run backtest
npm run backtest:json
```

Yahoo musi jawnie zwrócić skorygowane dane dzienne. Generator przerywa raport, jeżeli dostawca zwróci inną częstotliwość lub zbyt krótką serię. Wyniki można zapisać do pliku przez standardowe przekierowanie wyjścia, na przykład `npm run backtest > raport.md`.
