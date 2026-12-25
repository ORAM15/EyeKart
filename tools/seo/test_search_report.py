import io
import unittest
import zipfile

from search_report import aggregate


class SearchReport(unittest.TestCase):
    def test_totals_groups_and_privacy(self):
        with zipfile.ZipFile(io.BytesIO(), 'w') as sample:
            sample.writestr('Chart.csv', 'Date,Clicks,Impressions\n2026-01-01,5,90\n2026-01-02,1,10')
            sample.writestr('Countries.csv', 'Country,Clicks,Impressions\nKenya,5,60\nOther,1,40')
            sample.writestr('Queries.csv', 'Top queries,Clicks,Impressions\nEye Kart Healthcare Limited,1,12\n'
                             'eyekart,1,18\nspexlens.com,3,35\nprivate sample,0,5')
            result = aggregate(sample)
            self.assertEqual(result["Total"], {"Clicks": 6, "Impressions": 100, "CTR %": 6})
            self.assertEqual(result["Kenya"]["Clicks"], 5)
            self.assertEqual(result["EyeKart"]["CTR %"], 6.67)
            self.assertEqual(result["Spexlens"]["Impressions"], 35)
            self.assertNotIn('private sample', str(result))

    def test_incomplete_export_fails(self):
        with zipfile.ZipFile(io.BytesIO(), 'w') as sample:
            with self.assertRaises(ValueError):
                aggregate(sample)


if __name__ == '__main__':
    unittest.main()
