Card Config:
  type: custom:energy-horizon-card
  entity: sensor.kuchenka_mss310_energy
  comparison_preset: year_over_year
  interpretation: consumption
  neutral_threshold: 2
  show_forecast: true
  debug: true

Time Windows

[
  {
    "index": 0,
    "id": "current",
    "role": "current",
    "start": "2025-12-31T23:00:00.000Z",
    "end": "2026-12-12T15:44:24.313Z",
    "aggregation": "week"
  },
  {
    "index": 1,
    "id": "reference",
    "role": "reference",
    "start": "2024-12-31T23:00:00.000Z",
    "end": "2025-12-31T22:59:59.999Z",
    "aggregation": "week"
  }
]


LTS queries
{
  "type": "recorder/statistics_during_period",
  "start_time": "2024-12-31T23:00:00.000Z",
  "end_time": "2025-12-31T22:59:59.999Z",
  "statistic_ids": [
    "sensor.kuchenka_mss310_energy"
  ],
  "period": "week",
  "id": 56
}

---




--- 
## API responses

[
  {
    "sensor.kuchenka_mss310_energy": [
      {
        "start": 1766962800000,
        "end": 1767567600000,
        "last_reset": null,
        "state": 0,
        "sum": 73153,
        "change": 983
      },
      {
        "start": 1767567600000,
        "end": 1768172400000,
        "last_reset": null,
        "state": 1238,
        "sum": 81307,
        "change": 8154
      },
      {
        "start": 1768172400000,
        "end": 1768777200000,
        "last_reset": null,
        "state": 0,
        "sum": 84578,
        "change": 3271
      },
      {
        "start": 1768777200000,
        "end": 1769382000000,
        "last_reset": null,
        "state": 0,
        "sum": 84578,
        "change": 0
      },
      {
        "start": 1769382000000,
        "end": 1769986800000,
        "last_reset": null,
        "state": 0,
        "sum": 84578,
        "change": 0
      },
      {
        "start": 1769986800000,
        "end": 1770591600000,
        "last_reset": null,
        "state": 164,
        "sum": 86616,
        "change": 2038
      },
      {
        "start": 1770591600000,
        "end": 1771196400000,
        "last_reset": null,
        "state": 13,
        "sum": 89166,
        "change": 2550
      },
      {
        "start": 1771196400000,
        "end": 1771801200000,
        "last_reset": null,
        "state": 407,
        "sum": 93386,
        "change": 4220
      },
      {
        "start": 1771801200000,
        "end": 1772406000000,
        "last_reset": null,
        "state": 238,
        "sum": 97580,
        "change": 4194
      },
      {
        "start": 1772406000000,
        "end": 1773010800000,
        "last_reset": null,
        "state": 1119,
        "sum": 99856,
        "change": 2276
      },
      {
        "start": 1773010800000,
        "end": 1773615600000,
        "last_reset": null,
        "state": 79,
        "sum": 101942,
        "change": 2086
      },
      {
        "start": 1773615600000,
        "end": 1774220400000,
        "last_reset": null,
        "state": 442,
        "sum": 106714,
        "change": 4772
      },
      {
        "start": 1774220400000,
        "end": 1774821600000,
        "last_reset": null,
        "state": 1097,
        "sum": 112413,
        "change": 5699
      },
      {
        "start": 1774821600000,
        "end": 1775426400000,
        "last_reset": null,
        "state": 13,
        "sum": 113785,
        "change": 1372
      },
      {
        "start": 1775426400000,
        "end": 1776031200000,
        "last_reset": null,
        "state": 252,
        "sum": 115607,
        "change": 1822
      },
      {
        "start": 1776031200000,
        "end": 1776636000000,
        "last_reset": null,
        "state": 370,
        "sum": 118246,
        "change": 2639
      },
      {
        "start": 1776636000000,
        "end": 1777240800000,
        "last_reset": null,
        "state": 815,
        "sum": 124863,
        "change": 6617
      },
      {
        "start": 1777240800000,
        "end": 1777845600000,
        "last_reset": null,
        "state": 265,
        "sum": 127518,
        "change": 2655
      },
      {
        "start": 1777845600000,
        "end": 1778450400000,
        "last_reset": null,
        "state": 375,
        "sum": 129757,
        "change": 2239
      },
      {
        "start": 1778450400000,
        "end": 1779055200000,
        "last_reset": null,
        "state": 402,
        "sum": 133147,
        "change": 3390
      },
      {
        "start": 1779055200000,
        "end": 1779660000000,
        "last_reset": null,
        "state": 1006,
        "sum": 136561,
        "change": 3414
      },
      {
        "start": 1779660000000,
        "end": 1780264800000,
        "last_reset": null,
        "state": 816,
        "sum": 140135,
        "change": 3574
      },
      {
        "start": 1780264800000,
        "end": 1780869600000,
        "last_reset": null,
        "state": 0,
        "sum": 143212,
        "change": 3077
      },
      {
        "start": 1780869600000,
        "end": 1781474400000,
        "last_reset": null,
        "state": 635,
        "sum": 145040,
        "change": 1828
      },
      {
        "start": 1781474400000,
        "end": 1782079200000,
        "last_reset": null,
        "state": 1616,
        "sum": 150698,
        "change": 5658
      },
      {
        "start": 1782079200000,
        "end": 1782684000000,
        "last_reset": null,
        "state": 746,
        "sum": 153294,
        "change": 2596
      },
      {
        "start": 1782684000000,
        "end": 1783288800000,
        "last_reset": null,
        "state": 1107,
        "sum": 159137,
        "change": 5843
      },
      {
        "start": 1783288800000,
        "end": 1783893600000,
        "last_reset": null,
        "state": 780,
        "sum": 164151,
        "change": 5014
      },
      {
        "start": 1783893600000,
        "end": 1784498400000,
        "last_reset": null,
        "state": 313,
        "sum": 165991,
        "change": 1840
      },
      {
        "start": 1784498400000,
        "end": 1785103200000,
        "last_reset": null,
        "state": 18,
        "sum": 167486,
        "change": 1495
      },
      {
        "start": 1785103200000,
        "end": 1785708000000,
        "last_reset": null,
        "state": 1278,
        "sum": 168808,
        "change": 1322
      },
      {
        "start": 1785708000000,
        "end": 1786312800000,
        "last_reset": null,
        "state": 0,
        "sum": 168808,
        "change": 0
      },
      {
        "start": 1786312800000,
        "end": 1786917600000,
        "last_reset": null,
        "state": 0,
        "sum": 168808,
        "change": 0
      },
      {
        "start": 1786917600000,
        "end": 1787522400000,
        "last_reset": null,
        "state": 1376,
        "sum": 172780,
        "change": 3972
      },
      {
        "start": 1787522400000,
        "end": 1788127200000,
        "last_reset": null,
        "state": 1246,
        "sum": 183271,
        "change": 10491
      },
      {
        "start": 1788127200000,
        "end": 1788732000000,
        "last_reset": null,
        "state": 1219,
        "sum": 191709,
        "change": 8438
      },
      {
        "start": 1788732000000,
        "end": 1789336800000,
        "last_reset": null,
        "state": 1642,
        "sum": 200967,
        "change": 9258
      },
      {
        "start": 1789336800000,
        "end": 1789941600000,
        "last_reset": null,
        "state": 1283,
        "sum": 210276,
        "change": 9309
      },
      {
        "start": 1789941600000,
        "end": 1790546400000,
        "last_reset": null,
        "state": 756,
        "sum": 219975,
        "change": 9699
      },
      {
        "start": 1790546400000,
        "end": 1791151200000,
        "last_reset": null,
        "state": 2121,
        "sum": 229420,
        "change": 9445
      },
      {
        "start": 1791151200000,
        "end": 1791756000000,
        "last_reset": null,
        "state": 218,
        "sum": 234305,
        "change": 4885
      },
      {
        "start": 1796598000000,
        "end": 1797202800000,
        "last_reset": null,
        "state": 10,
        "sum": 227,
        "change": -234078
      }
    ]
  },
  {
    "sensor.kuchenka_mss310_energy": [
      {
        "start": 1735513200000,
        "end": 1736118000000,
        "last_reset": null,
        "state": 914,
        "sum": 321779,
        "change": 3668
      },
      {
        "start": 1736118000000,
        "end": 1736722800000,
        "last_reset": null,
        "state": 1937,
        "sum": 327985,
        "change": 6206
      },
      {
        "start": 1736722800000,
        "end": 1737327600000,
        "last_reset": null,
        "state": 423,
        "sum": 333110,
        "change": 5125
      },
      {
        "start": 1737327600000,
        "end": 1737932400000,
        "last_reset": null,
        "state": 774,
        "sum": 338068,
        "change": 4958
      },
      {
        "start": 1737932400000,
        "end": 1738537200000,
        "last_reset": null,
        "state": 827,
        "sum": 341918,
        "change": 3850
      },
      {
        "start": 1738537200000,
        "end": 1739142000000,
        "last_reset": null,
        "state": 850,
        "sum": 345565,
        "change": 3647
      },
      {
        "start": 1739142000000,
        "end": 1739746800000,
        "last_reset": null,
        "state": 157,
        "sum": 348029,
        "change": 2464
      },
      {
        "start": 1739746800000,
        "end": 1740351600000,
        "last_reset": null,
        "state": 1106,
        "sum": 354140,
        "change": 6111
      },
      {
        "start": 1740351600000,
        "end": 1740956400000,
        "last_reset": null,
        "state": 416,
        "sum": 358208,
        "change": 4068
      },
      {
        "start": 1740956400000,
        "end": 1741561200000,
        "last_reset": null,
        "state": 977,
        "sum": 362534,
        "change": 4326
      },
      {
        "start": 1741561200000,
        "end": 1742166000000,
        "last_reset": null,
        "state": 1158,
        "sum": 366753,
        "change": 4219
      },
      {
        "start": 1742166000000,
        "end": 1742770800000,
        "last_reset": null,
        "state": 117,
        "sum": 369905,
        "change": 3152
      },
      {
        "start": 1742770800000,
        "end": 1743372000000,
        "last_reset": null,
        "state": 1246,
        "sum": 374653,
        "change": 4748
      },
      {
        "start": 1743372000000,
        "end": 1743976800000,
        "last_reset": null,
        "state": 545,
        "sum": 379794,
        "change": 5141
      },
      {
        "start": 1743976800000,
        "end": 1744581600000,
        "last_reset": null,
        "state": 314,
        "sum": 383345,
        "change": 3551
      },
      {
        "start": 1744581600000,
        "end": 1745186400000,
        "last_reset": null,
        "state": 35,
        "sum": 386270,
        "change": 2925
      },
      {
        "start": 1745186400000,
        "end": 1745791200000,
        "last_reset": null,
        "state": 324,
        "sum": 390174,
        "change": 3904
      },
      {
        "start": 1745791200000,
        "end": 1746396000000,
        "last_reset": null,
        "state": 617,
        "sum": 392609,
        "change": 2435
      },
      {
        "start": 1746396000000,
        "end": 1747000800000,
        "last_reset": null,
        "state": 34,
        "sum": 395065,
        "change": 2456
      },
      {
        "start": 1747000800000,
        "end": 1747605600000,
        "last_reset": null,
        "state": 338,
        "sum": 398264,
        "change": 3199
      },
      {
        "start": 1747605600000,
        "end": 1748210400000,
        "last_reset": null,
        "state": 1156,
        "sum": 402608,
        "change": 4344
      },
      {
        "start": 1748210400000,
        "end": 1748815200000,
        "last_reset": null,
        "state": 121,
        "sum": 404201,
        "change": 1593
      },
      {
        "start": 1748815200000,
        "end": 1749420000000,
        "last_reset": null,
        "state": 181,
        "sum": 406747,
        "change": 2546
      },
      {
        "start": 1749420000000,
        "end": 1750024800000,
        "last_reset": null,
        "state": 549,
        "sum": 411184,
        "change": 4437
      },
      {
        "start": 1750024800000,
        "end": 1750629600000,
        "last_reset": null,
        "state": 1028,
        "sum": 414970,
        "change": 3786
      },
      {
        "start": 1750629600000,
        "end": 1751234400000,
        "last_reset": null,
        "state": 34,
        "sum": 417424,
        "change": 2454
      },
      {
        "start": 1751234400000,
        "end": 1751839200000,
        "last_reset": null,
        "state": 131,
        "sum": 421293,
        "change": 3869
      },
      {
        "start": 1751839200000,
        "end": 1752444000000,
        "last_reset": null,
        "state": 34,
        "sum": 424441,
        "change": 3148
      },
      {
        "start": 1752444000000,
        "end": 1753048800000,
        "last_reset": null,
        "state": 5,
        "sum": 425183,
        "change": 742
      },
      {
        "start": 1753653600000,
        "end": 1754258400000,
        "last_reset": null,
        "state": 122,
        "sum": 616,
        "change": -424567
      },
      {
        "start": 1754258400000,
        "end": 1754863200000,
        "last_reset": null,
        "state": 395,
        "sum": 5810,
        "change": 5194
      },
      {
        "start": 1754863200000,
        "end": 1755468000000,
        "last_reset": null,
        "state": 141,
        "sum": 7666,
        "change": 1856
      },
      {
        "start": 1755468000000,
        "end": 1756072800000,
        "last_reset": null,
        "state": 142,
        "sum": 10687,
        "change": 3021
      },
      {
        "start": 1756072800000,
        "end": 1756677600000,
        "last_reset": null,
        "state": 30,
        "sum": 12074,
        "change": 1387
      },
      {
        "start": 1756677600000,
        "end": 1757282400000,
        "last_reset": null,
        "state": 30,
        "sum": 16082,
        "change": 4008
      },
      {
        "start": 1757282400000,
        "end": 1757887200000,
        "last_reset": null,
        "state": 221,
        "sum": 18805,
        "change": 2723
      },
      {
        "start": 1757887200000,
        "end": 1758492000000,
        "last_reset": null,
        "state": 1156,
        "sum": 23202,
        "change": 4397
      },
      {
        "start": 1758492000000,
        "end": 1759096800000,
        "last_reset": null,
        "state": 1005,
        "sum": 27041,
        "change": 3839
      },
      {
        "start": 1759096800000,
        "end": 1759701600000,
        "last_reset": null,
        "state": 1183,
        "sum": 31328,
        "change": 4287
      },
      {
        "start": 1759701600000,
        "end": 1760306400000,
        "last_reset": null,
        "state": 442,
        "sum": 35615,
        "change": 4287
      },
      {
        "start": 1760306400000,
        "end": 1760911200000,
        "last_reset": null,
        "state": 835,
        "sum": 40315,
        "change": 4700
      },
      {
        "start": 1760911200000,
        "end": 1761519600000,
        "last_reset": null,
        "state": 143,
        "sum": 42794,
        "change": 2479
      },
      {
        "start": 1761519600000,
        "end": 1762124400000,
        "last_reset": null,
        "state": 45,
        "sum": 45752,
        "change": 2958
      },
      {
        "start": 1762124400000,
        "end": 1762729200000,
        "last_reset": null,
        "state": 251,
        "sum": 47296,
        "change": 1544
      },
      {
        "start": 1762729200000,
        "end": 1763334000000,
        "last_reset": null,
        "state": 932,
        "sum": 51099,
        "change": 3803
      },
      {
        "start": 1763334000000,
        "end": 1763938800000,
        "last_reset": null,
        "state": 702,
        "sum": 54945,
        "change": 3846
      },
      {
        "start": 1763938800000,
        "end": 1764543600000,
        "last_reset": null,
        "state": 946,
        "sum": 59295,
        "change": 4350
      },
      {
        "start": 1764543600000,
        "end": 1765148400000,
        "last_reset": null,
        "state": 315,
        "sum": 62395,
        "change": 3100
      },
      {
        "start": 1765148400000,
        "end": 1765753200000,
        "last_reset": null,
        "state": 731,
        "sum": 66180,
        "change": 3785
      },
      {
        "start": 1765753200000,
        "end": 1766358000000,
        "last_reset": null,
        "state": 328,
        "sum": 68870,
        "change": 2690
      },
      {
        "start": 1766358000000,
        "end": 1766962800000,
        "last_reset": null,
        "state": 636,
        "sum": 72170,
        "change": 3300
      },
      {
        "start": 1766962800000,
        "end": 1767567600000,
        "last_reset": null,
        "state": 0,
        "sum": 73153,
        "change": 983
      }
    ]
  }
]