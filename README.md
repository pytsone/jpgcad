# JPG do CAD

Lekka aplikacja webowa do lokalnej wektoryzacji skanów technicznych i ręcznego poprawiania wyniku. Obraz nie jest wysyłany na serwer.

## Uruchomienie

Wymagany jest Node.js 18 lub nowszy do testów oraz dowolny prosty serwer HTTP do uruchomienia strony:

```sh
npm test
python3 -m http.server 4173
```

Otwórz `http://localhost:4173`.

## Funkcje

- Wczytanie JPG, PNG lub WebP (do 25 MB).
- Wektoryzacja linii przez binaryzację i szkieletyzację obrazu; próg wykrywania i filtr długości są regulowane.
- Ręczne rysowanie odcinków, polilinii, prostokątów i okręgów, wybór warstwy oraz usuwanie i cofanie elementów.
- Kalibracja skali na podstawie wskazanego odcinka o znanej długości.
- Eksport geometrii do DXF z warstwami i jednostkami CAD.

Wynik automatyczny jest przybliżony i wymaga sprawdzenia. Szkieletyzacja najlepiej działa na czytelnych rysunkach liniowych; tekst, kreskowanie, szum i linie stykające się mogą wymagać ręcznej korekty. DXF zawiera geometrię wektorową, a nie osadzony obraz źródłowy. Bez kalibracji współrzędne są eksportowane w pikselach jako jednostki umowne.
