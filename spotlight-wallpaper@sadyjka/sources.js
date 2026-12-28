// Turns the answers of the picture services into one common shape:
// { id, title, description, credit, imageUrl, infoUrl }
// Bing also tells the date of each picture and offers a small preview.

const isHttps = url => typeof url === 'string' && url.startsWith('https://');
const makeId = (service, name) => `${service}-${String(name).replace(/[^\w-]/g, '')}`;

function parseSpotlight(text) {
    const pictures = JSON.parse(text).batchrsp.items
        .map(({ item }) => JSON.parse(item).ad)
        .filter(ad => ad.entityId && ad.landscapeImage && isHttps(ad.landscapeImage.asset))
        .map(ad => {
            const infoUrl = (ad.ctaUri || '').replace(/^microsoft-edge:/, '');
            return {
                id: makeId('spotlight', ad.entityId),
                title: ad.title || '',
                description: ad.description || '',
                credit: ad.copyright || '',
                imageUrl: ad.landscapeImage.asset,
                infoUrl: isHttps(infoUrl) ? infoUrl : '',
            };
        });
    if (!pictures.length) throw new Error('Spotlight offered no pictures');
    return pictures;
}

function parseBing(text) {
    const pictures = JSON.parse(text).images.map(image => {
        // "Some place, some country (© Photographer/Agency)"
        const [, description, credit] = image.copyright.match(/^(.*?)\s*\((©.*)\)$/) || [null, image.copyright, ''];
        return {
            // "/th?id=OHR.SomePlace_EN-US123" -> "SomePlace", the same in every region
            id: makeId('bing', image.urlbase.replace(/^.*OHR\./, '').replace(/_.*$/, '')),
            title: image.title || '',
            description,
            credit,
            imageUrl: `https://www.bing.com${image.urlbase}_UHD.jpg`,
            infoUrl: isHttps(image.copyrightlink) ? image.copyrightlink : '',
            date: image.startdate.replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3'),
            previewUrl: `https://www.bing.com${image.urlbase}_UHD.jpg&w=320&h=180&c=4`,
        };
    });
    if (!pictures.length) throw new Error('Bing offered no pictures');
    return pictures;
}

const SPOTLIGHT = {
    name: 'Spotlight',
    url: region => 'https://fd.api.iris.microsoft.com/v4/api/selection?placement=88000820&bcnt=4' +
        `&country=${region.split('-')[1]}&locale=${region}&fmt=json`,
    parse: parseSpotlight,
};

// Answers with the pictures of the last 8 days.
const BING = {
    name: 'Bing',
    url: region => `https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=8&mkt=${region}`,
    parse: parseBing,
};

// A region is a language and a country, such as "en-US".
// In order of preference: the next one is only asked when the one before fails.
var SOURCES = [SPOTLIGHT, BING];
var ARCHIVE = BING;
