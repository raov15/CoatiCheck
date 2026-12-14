"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.decodeEmployeePhoto = decodeEmployeePhoto;
/** Only a bounded JPEG from the mobile capture; never serve arbitrary uploaded HTML/SVG. */
function decodeEmployeePhoto(value) {
    if (value === undefined || value === null)
        return null;
    if (typeof value !== 'string' || value.length === 0 || value.length > 1400000 || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value))
        throw Error('La foto no es válida o supera 1 MB');
    const photo = Buffer.from(value, 'base64');
    if (photo.toString('base64') !== value || photo.length < 4 || photo.length > 1024 * 1024 || photo[0] !== 0xff || photo[1] !== 0xd8 || photo[2] !== 0xff || photo[photo.length - 2] !== 0xff || photo[photo.length - 1] !== 0xd9)
        throw Error('La foto debe ser JPEG y no superar 1 MB');
    return photo;
}
